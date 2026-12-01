//! Combining PowerPoint (.pptx) files. A port of lib/pptx/merge.ts (same
//! rules, messages and warnings), reading from and writing to disk.
//!
//! How it works: a .pptx is a zip of XML "parts" linked together by
//! relationship (.rels) files. The first presentation is kept as it is. For
//! each later one, we start from its slides and follow their relationships
//! (layouts, slide masters, themes, pictures, charts, notes...), copying every
//! part we reach under a new, unique name and rewriting the links to match.
//! The new slides and slide masters are then listed in presentation.xml.
//!
//! Unlike the browser version, only the small XML parts are unpacked into
//! memory. Pictures, video and every part copied unchanged go straight from
//! the input zip to the output zip, still compressed ("raw copy"), so 1 GB
//! presentations don't need 1 GB of memory and nothing is re-encoded.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use regex_lite::{escape, Captures, Regex};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use super::{Failure, Merged, MAX_FILES, MAX_FILE_BYTES};

/// Combined unpacked size of the XML read into memory, so a tiny "zip bomb"
/// can't exhaust memory.
const MAX_UNPACKED_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_ENTRIES: usize = 20_000;

const NO_FILES: &str = "Add at least two presentations to combine.";
const TOO_LARGE_UNPACKED: &str =
    "These presentations are too big to combine once unpacked. Remove some and try again.";
const ENCRYPTED: &str = "This presentation is password-protected, so it can't be combined.";
const MACROS: &str = "This presentation contains macros, so it can't be combined.";
const NO_SLIDES: &str = "This presentation has no slides.";
const UNREADABLE: &str = "This presentation couldn't be read. It may be damaged.";
const UNSUPPORTED: &str = "This presentation contains something that can't be combined safely.";
const MERGE_FAILED: &str = "Something went wrong while combining. Please try again.";

const SLIDE_SIZE_DIFFERS: &str = "Some presentations use a different slide size from the first one, so their slides may not fit the page exactly.";
const COMMENTS_REMOVED: &str = "Comments from the second presentation onwards weren't included.";
const FONTS_NOT_INCLUDED: &str = "Embedded fonts from the second presentation onwards weren't included, so some text may look different.";

const NS_PML: &str = "http://schemas.openxmlformats.org/presentationml/2006/main";
const NS_REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const CT_PRESENTATION: &str =
    "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml";
const CT_SLIDE_MASTER: &str =
    "application/vnd.openxmlformats-officedocument.presentationml.slidemaster+xml";
const SECTIONS_EXT: &str = "{521415D9-36F7-43E2-AB2F-B90AF26B5E84}";
const FIRST_MASTER_ID: u64 = 2147483648; // slide master / layout ids start here
const MAX_MASTER_ID: u64 = 4294967295;
const MAX_SLIDE_ID: u64 = 2147483647;

fn rt_slide() -> String {
    format!("{NS_REL}/slide")
}
fn rt_slide_master() -> String {
    format!("{NS_REL}/slideMaster")
}
fn rt_notes_master() -> String {
    format!("{NS_REL}/notesMaster")
}

fn stop(message: &str, index: Option<usize>) -> Failure {
    Failure::new(message, index)
}

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid regex")
}

// --- Small XML / path helpers -------------------------------------------------

/// Decodes a part's XML: UTF-16 (with a byte-order mark) or UTF-8.
fn xml_text(bytes: &[u8]) -> String {
    let utf16 = |le: bool| {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) })
            .collect();
        let text = String::from_utf16_lossy(&units);
        re(r#"(?i)encoding=["']UTF-16["']"#).replace(&text, r#"encoding="UTF-8""#).into_owned()
    };
    match bytes {
        [0xff, 0xfe, ..] => utf16(true),
        [0xfe, 0xff, ..] => utf16(false),
        [0xef, 0xbb, 0xbf, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => String::from_utf8_lossy(bytes).into_owned(),
    }
}

fn unescape_xml(s: &str) -> String {
    re(r"(?i)&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);")
        .replace_all(s, |c: &Captures| {
            let k = c[1].to_lowercase();
            match k.as_str() {
                "amp" => "&".into(),
                "lt" => "<".into(),
                "gt" => ">".into(),
                "quot" => "\"".into(),
                "apos" => "'".into(),
                _ => {
                    let code = match k.strip_prefix("#x") {
                        Some(hex) => u32::from_str_radix(hex, 16).ok(),
                        None => k[1..].parse::<u32>().ok(),
                    };
                    code.and_then(char::from_u32).map(String::from).unwrap_or_else(|| c[0].to_string())
                }
            }
        })
        .into_owned()
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Attributes of one start tag, e.g. `<a b="1" c:d='2'>` → {b: "1", "c:d": "2"}.
fn attributes(tag: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for c in re(r#"([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')"#).captures_iter(tag) {
        let value = c.get(2).or_else(|| c.get(3)).map_or("", |m| m.as_str());
        out.insert(c[1].to_string(), unescape_xml(value));
    }
    out
}

/// The prefix bound to a namespace ("" for the default namespace), or None.
fn ns_prefix(xml: &str, uri: &str) -> Option<String> {
    let pattern = format!(r#"xmlns(?::([\w.-]+))?\s*=\s*["']{}["']"#, escape(uri));
    re(&pattern).captures(xml).map(|c| c.get(1).map_or(String::new(), |m| m.as_str().to_string()))
}

/// "p" → "p:" (regex-escaped), "" → "".
fn q(prefix: &str) -> String {
    if prefix.is_empty() { String::new() } else { format!("{}:", escape(prefix)) }
}

fn dir_of(path: &str) -> &str {
    path.rfind('/').map_or("", |i| &path[..i])
}

fn base_name(path: &str) -> &str {
    path.rfind('/').map_or(path, |i| &path[i + 1..])
}

fn rels_path_of(path: &str) -> String {
    let dir = dir_of(path);
    format!("{}_rels/{}.rels", if dir.is_empty() { String::new() } else { format!("{dir}/") }, base_name(path))
}

/// Resolves a relationship target against the source part's folder; None if it escapes the package.
fn resolve_path(from_dir: &str, target: &str) -> Option<String> {
    let joined = match target.strip_prefix('/') {
        Some(abs) => abs.to_string(),
        None if from_dir.is_empty() => target.to_string(),
        None => format!("{from_dir}/{target}"),
    };
    let mut out: Vec<&str> = Vec::new();
    for seg in joined.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                out.pop()?;
            }
            _ => out.push(seg),
        }
    }
    if out.is_empty() { None } else { Some(out.join("/")) }
}

/// Relative target from a folder to a part, e.g. ("ppt/slides", "ppt/media/a.png") → "../media/a.png".
fn relative_path(from_dir: &str, to: &str) -> String {
    let a: Vec<&str> = if from_dir.is_empty() { Vec::new() } else { from_dir.split('/').collect() };
    let b: Vec<&str> = to.split('/').collect();
    let mut i = 0;
    while i < a.len() && i + 1 < b.len() && a[i].to_lowercase() == b[i].to_lowercase() {
        i += 1;
    }
    format!("{}{}", "../".repeat(a.len() - i), b[i..].join("/"))
}

/// Like JavaScript's decodeURIComponent, returning the input when it isn't valid.
fn safe_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok());
            match hex {
                Some(b) => {
                    out.push(b);
                    i += 3;
                }
                None => return s.to_string(),
            }
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_string())
}

/// "ppt/media/image1.png" → next free "ppt/media/imageN.png" (case-insensitive).
fn unique_name(path: &str, used: &mut HashSet<String>) -> String {
    let dir = re(r"[^A-Za-z0-9_/.-]").replace_all(dir_of(path), "").into_owned();
    let file = base_name(path);
    let dot = file.rfind('.').filter(|&d| d > 0);
    let stem_raw = dot.map_or(file, |d| &file[..d]);
    let stem = re(r"[^A-Za-z0-9_-]").replace_all(stem_raw, "").into_owned();
    let stem = re(r"\d+$").replace(&stem, "").into_owned();
    let stem = if stem.is_empty() { "part".to_string() } else { stem };
    let ext = dot.map_or(String::new(), |d| re(r"[^A-Za-z0-9.]").replace_all(&file[d..], "").into_owned());
    let mut n = 1u64;
    loop {
        let candidate = format!("{}{stem}{n}{ext}", if dir.is_empty() { String::new() } else { format!("{dir}/") });
        if used.insert(candidate.to_lowercase()) {
            return candidate;
        }
        n += 1;
    }
}

// --- Relationships and content types --------------------------------------------

#[derive(Clone)]
struct Rel {
    id: String,
    kind_uri: String,
    target: String,
    external: bool,
}

fn parse_rels(xml: &str) -> Vec<Rel> {
    let mut rels = Vec::new();
    for m in re(r"<(?:[\w.-]+:)?Relationship\b[^>]*>").find_iter(xml) {
        let a = attributes(m.as_str());
        let (Some(id), Some(kind_uri), Some(target)) = (a.get("Id"), a.get("Type"), a.get("Target")) else {
            continue;
        };
        rels.push(Rel {
            id: id.clone(),
            kind_uri: kind_uri.clone(),
            target: target.clone(),
            external: a.get("TargetMode").is_some_and(|m| m.to_lowercase() == "external"),
        });
    }
    rels
}

fn build_rels(rels: &[Rel]) -> Vec<u8> {
    let items: String = rels
        .iter()
        .map(|r| {
            format!(
                r#"<Relationship Id="{}" Type="{}" Target="{}"{}/>"#,
                escape_xml(&r.id),
                escape_xml(&r.kind_uri),
                escape_xml(&r.target),
                if r.external { r#" TargetMode="External""# } else { "" }
            )
        })
        .collect();
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">{items}</Relationships>").into_bytes()
}

fn rel_kind(kind_uri: &str) -> String {
    kind_uri.rsplit('/').next().unwrap_or("").to_lowercase()
}

/// A map that remembers insertion order, like a JavaScript Map: setting an
/// existing key keeps its place.
struct Ordered<V> {
    keys: Vec<String>,
    values: HashMap<String, V>,
}

impl<V> Ordered<V> {
    fn new() -> Self {
        Self { keys: Vec::new(), values: HashMap::new() }
    }
    fn set(&mut self, key: String, value: V) {
        if !self.values.contains_key(&key) {
            self.keys.push(key.clone());
        }
        self.values.insert(key, value);
    }
    fn get(&self, key: &str) -> Option<&V> {
        self.values.get(key)
    }
    fn contains(&self, key: &str) -> bool {
        self.values.contains_key(key)
    }
    fn iter(&self) -> impl Iterator<Item = (&String, &V)> {
        self.keys.iter().map(|k| (k, &self.values[k]))
    }
}

impl<V: Clone> Clone for Ordered<V> {
    fn clone(&self) -> Self {
        Self { keys: self.keys.clone(), values: self.values.clone() }
    }
}

/// (original spelling, content type), keyed by lower-case extension / part name.
#[derive(Clone)]
struct ContentTypes {
    defaults: Ordered<(String, String)>,
    overrides: Ordered<(String, String)>,
}

fn parse_content_types(xml: &str) -> ContentTypes {
    let mut types = ContentTypes { defaults: Ordered::new(), overrides: Ordered::new() };
    for c in re(r"<(?:[\w.-]+:)?(Default|Override)\b[^>]*>").captures_iter(xml) {
        let a = attributes(&c[0]);
        let Some(kind) = a.get("ContentType").filter(|t| !t.is_empty()) else { continue };
        if &c[1] == "Default" {
            if let Some(ext) = a.get("Extension").filter(|e| !e.is_empty()) {
                types.defaults.set(ext.to_lowercase(), (ext.clone(), kind.clone()));
            }
        } else if let Some(name) = a.get("PartName").filter(|n| !n.is_empty()) {
            let name = name.strip_prefix('/').unwrap_or(name).to_string();
            types.overrides.set(name.to_lowercase(), (name, kind.clone()));
        }
    }
    types
}

fn content_type_of(types: &ContentTypes, path: &str) -> Option<String> {
    if let Some((_, kind)) = types.overrides.get(&path.to_lowercase()) {
        return Some(kind.clone());
    }
    let dot = path.rfind('.')?;
    types.defaults.get(&path[dot + 1..].to_lowercase()).map(|(_, kind)| kind.clone())
}

fn build_content_types(types: &ContentTypes) -> Vec<u8> {
    let d: String = types
        .defaults
        .iter()
        .map(|(_, (ext, kind))| format!(r#"<Default Extension="{}" ContentType="{}"/>"#, escape_xml(ext), escape_xml(kind)))
        .collect();
    let o: String = types
        .overrides
        .iter()
        .map(|(_, (name, kind))| format!(r#"<Override PartName="/{}" ContentType="{}"/>"#, escape_xml(name), escape_xml(kind)))
        .collect();
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">{d}{o}</Types>").into_bytes()
}

// --- Opening one presentation -------------------------------------------------------

struct Deck {
    zip: ZipArchive<BufReader<File>>,
    /// Lower-case name → exact zip name, for every entry (part names are case-insensitive).
    names: HashMap<String, String>,
    /// Exact names of the files, in zip order.
    order: Vec<String>,
    /// Exact name → index in the zip.
    index: HashMap<String, usize>,
    types: ContentTypes,
    pres_path: String,
    pres_xml: String,
    pres_rels: Vec<Rel>,
    /// Slide part names, in presentation order.
    slides: Vec<String>,
    slide_size: Option<String>,
    has_embedded_fonts: bool,
}

impl Deck {
    fn find_part(&self, path: &str) -> Option<String> {
        self.names
            .get(&path.to_lowercase())
            .or_else(|| self.names.get(&safe_decode(path).to_lowercase()))
            .cloned()
    }

    /// Unpacks one part into memory, counting it against the shared budget.
    fn read(&mut self, name: &str, budget: &mut u64, index: Option<usize>) -> Result<Vec<u8>, Failure> {
        let i = *self.index.get(name).ok_or_else(|| stop(UNREADABLE, index))?;
        let mut file = self.zip.by_index(i).map_err(|_| stop(UNREADABLE, index))?;
        let size = file.size();
        if size > *budget {
            return Err(stop(TOO_LARGE_UNPACKED, index));
        }
        *budget -= size;
        let mut bytes = Vec::with_capacity(size as usize);
        file.read_to_end(&mut bytes).map_err(|_| stop(UNREADABLE, index))?;
        Ok(bytes)
    }
}

/// Opens and checks one presentation, reading only the XML it needs.
fn open_deck(path: &Path, index: Option<usize>, budget: &mut u64) -> Result<Deck, Failure> {
    let mut file = File::open(path).map_err(|_| stop(UNREADABLE, index))?;
    let mut magic = [0u8; 4];
    let _ = file.read(&mut magic);
    // Password-protected Office files aren't zips: they're an older "compound file" container.
    if magic == [0xd0, 0xcf, 0x11, 0xe0] {
        return Err(stop(ENCRYPTED, index));
    }
    if magic != [0x50, 0x4b, 0x03, 0x04] {
        return Err(stop(UNREADABLE, index));
    }
    let file = File::open(path).map_err(|_| stop(UNREADABLE, index))?;
    let zip = ZipArchive::new(BufReader::new(file)).map_err(|_| stop(UNREADABLE, index))?;

    let mut names = HashMap::new();
    let mut order = Vec::new();
    let mut by_name = HashMap::new();
    for i in 0..zip.len() {
        let name = match zip.name_for_index(i) {
            Some(Ok(name)) => name.into_owned(),
            _ => return Err(stop(UNREADABLE, index)),
        };
        if name.ends_with('/') {
            continue;
        }
        if order.len() >= MAX_ENTRIES {
            return Err(stop(UNSUPPORTED, index));
        }
        let lower = name.to_lowercase();
        if names.insert(lower, name.clone()).is_some() {
            return Err(stop(UNREADABLE, index));
        }
        by_name.insert(name.clone(), i);
        order.push(name);
    }
    for lower in names.keys() {
        if lower.ends_with("vbaproject.bin") || lower.starts_with("ppt/activex/") {
            return Err(stop(MACROS, index));
        }
    }

    let mut deck = Deck {
        zip,
        names,
        order,
        index: by_name,
        types: ContentTypes { defaults: Ordered::new(), overrides: Ordered::new() },
        pres_path: String::new(),
        pres_xml: String::new(),
        pres_rels: Vec::new(),
        slides: Vec::new(),
        slide_size: None,
        has_embedded_fonts: false,
    };
    let unreadable = || stop(UNREADABLE, index);

    let types_name = deck.find_part("[Content_Types].xml").ok_or_else(unreadable)?;
    let root_rels_name = deck.find_part("_rels/.rels").ok_or_else(unreadable)?;
    deck.types = parse_content_types(&xml_text(&deck.read(&types_name, budget, index)?));
    let root_rels = parse_rels(&xml_text(&deck.read(&root_rels_name, budget, index)?));

    let main = root_rels.iter().find(|r| !r.external && rel_kind(&r.kind_uri) == "officedocument");
    let pres_path = main
        .and_then(|m| resolve_path("", &m.target))
        .and_then(|t| deck.find_part(&t))
        .ok_or_else(unreadable)?;
    if content_type_of(&deck.types, &pres_path).is_some_and(|t| t.to_lowercase().contains("macroenabled")) {
        return Err(stop(MACROS, index));
    }
    let pres_xml = xml_text(&deck.read(&pres_path, budget, index)?);
    let Some(p) = ns_prefix(&pres_xml, NS_PML) else {
        // "Strict" Office files use different namespaces and can't be mixed with ordinary ones.
        let strict = pres_xml.to_lowercase().contains("purl.oclc.org/ooxml");
        return Err(stop(if strict { UNSUPPORTED } else { UNREADABLE }, index));
    };
    let r = ns_prefix(&pres_xml, NS_REL).filter(|r| !r.is_empty()).ok_or_else(unreadable)?;

    let pres_rels_name = deck.find_part(&rels_path_of(&pres_path)).ok_or_else(unreadable)?;
    let pres_rels = parse_rels(&xml_text(&deck.read(&pres_rels_name, budget, index)?));

    let pp = q(&p);
    let mut slides: Vec<String> = Vec::new();
    let list_re = re(&format!(r"<{pp}sldIdLst\b[^>]*>([\s\S]*?)</{pp}sldIdLst>"));
    if let Some(list) = list_re.captures(&pres_xml) {
        for m in re(&format!(r"<{pp}sldId\b[^>]*>")).find_iter(&list[1]) {
            let rid = attributes(m.as_str()).get(&format!("{r}:id")).cloned();
            let rel = pres_rels.iter().find(|x| Some(&x.id) == rid.as_ref() && !x.external);
            let slide = rel
                .and_then(|rel| resolve_path(dir_of(&pres_path), &rel.target))
                .and_then(|t| deck.find_part(&t));
            match slide {
                Some(slide) if !slides.contains(&slide) => slides.push(slide),
                _ => return Err(unreadable()),
            }
        }
    }
    if slides.is_empty() {
        return Err(stop(NO_SLIDES, index));
    }

    let slide_size = re(&format!(r"<{pp}sldSz\b[^>]*>")).find(&pres_xml).map(|m| {
        let a = attributes(m.as_str());
        let get = |k: &str| a.get(k).cloned().unwrap_or_else(|| "undefined".into());
        format!("{}x{}", get("cx"), get("cy"))
    });
    deck.has_embedded_fonts = re(&format!(r"<{pp}embeddedFont\b")).is_match(&pres_xml);
    deck.slide_size = slide_size;
    deck.slides = slides;
    deck.pres_rels = pres_rels;
    deck.pres_xml = pres_xml;
    deck.pres_path = pres_path;
    Ok(deck)
}

/// Reads one presentation's slide count (also catches password-protected / damaged files early).
pub fn inspect(path: &Path) -> Result<usize, Failure> {
    let mut budget = MAX_UNPACKED_BYTES;
    Ok(open_deck(path, None, &mut budget)?.slides.len())
}

// --- Merging ------------------------------------------------------------------------

/// Where one output entry comes from.
enum Source {
    /// Copied unchanged (and still compressed) from a deck's zip entry.
    Copy(usize, String),
    /// New or rewritten content.
    Data(Vec<u8>),
}

/// Merges presentations, in the given order, into one new .pptx at `out_path`.
pub fn merge(paths: &[&Path], out_path: &Path) -> Result<Merged, Failure> {
    if paths.len() < 2 {
        return Err(stop(NO_FILES, None));
    }
    if paths.len() > MAX_FILES {
        return Err(Failure::too_many_files());
    }
    for (i, path) in paths.iter().enumerate() {
        let size = std::fs::metadata(path).map_err(|_| stop(UNREADABLE, Some(i)))?.len();
        if size > MAX_FILE_BYTES {
            return Err(Failure::file_too_large(Some(i)));
        }
    }
    let mut budget = MAX_UNPACKED_BYTES;
    let mut decks = Vec::with_capacity(paths.len());
    for (i, path) in paths.iter().enumerate() {
        decks.push(open_deck(path, Some(i), &mut budget)?);
    }
    let (out, types, slide_count, warnings) = plan(&mut decks, &mut budget)?;
    write(&mut decks, &out, &types, out_path).map_err(|_| stop(MERGE_FAILED, None))?;
    Ok(Merged { count: slide_count, warnings })
}

type Plan = (Ordered<Source>, ContentTypes, usize, Vec<String>);

/// Works out every output entry. Only XML is read here; nothing is written.
fn plan(decks: &mut [Deck], budget: &mut u64) -> Result<Plan, Failure> {
    let (base, rest) = decks.split_first_mut().expect("at least two decks");
    let mut out: Ordered<Source> = Ordered::new();
    for name in &base.order {
        out.set(name.clone(), Source::Copy(0, name.clone()));
    }
    let mut used: HashSet<String> = base.names.keys().cloned().collect();
    let mut types = base.types.clone();
    types.overrides.set(base.pres_path.to_lowercase(), (base.pres_path.clone(), CT_PRESENTATION.into()));
    if !types.defaults.contains("rels") {
        types.defaults.set("rels".into(), ("rels".into(), "application/vnd.openxmlformats-package.relationships+xml".into()));
    }
    if !types.defaults.contains("xml") {
        types.defaults.set("xml".into(), ("xml".into(), "application/xml".into()));
    }

    let p = ns_prefix(&base.pres_xml, NS_PML).unwrap_or_else(|| "p".into());
    let r = ns_prefix(&base.pres_xml, NS_REL).unwrap_or_else(|| "r".into());
    let pp = q(&p);
    let tag = |name: &str| if p.is_empty() { name.to_string() } else { format!("{p}:{name}") };
    let pres_dir = dir_of(&base.pres_path).to_string();
    let mut pres_rels = base.pres_rels.clone();
    let mut rel_ids: HashSet<String> = pres_rels.iter().map(|x| x.id.clone()).collect();
    let next_rel_id = |pres_rels: &Vec<Rel>, rel_ids: &mut HashSet<String>| {
        let mut n = pres_rels.len() + 1;
        while rel_ids.contains(&format!("rId{n}")) {
            n += 1;
        }
        let id = format!("rId{n}");
        rel_ids.insert(id.clone());
        id
    };

    // Sections list slides by id; slides added after them would belong to no
    // section, which PowerPoint treats as damage. So sections are removed.
    let sections = re(&format!(
        r#"(?i)<{pp}ext\b[^>]*uri\s*=\s*["']{}["'][^>]*>[\s\S]*?</{pp}ext>"#,
        escape(SECTIONS_EXT)
    ));
    let mut pres = sections.replace(&base.pres_xml, "").into_owned();
    let master_list_end = re(&format!("</{pp}sldMasterIdLst>"));
    let slide_list_end = re(&format!("</{pp}sldIdLst>"));
    if !master_list_end.is_match(&pres) || !slide_list_end.is_match(&pres) {
        return Err(stop(UNREADABLE, Some(0)));
    }

    // Next free ids. Slide ids are 256…2^31-1; slide master and layout ids
    // share one range from 2^31 and must be unique across the presentation.
    let ids_in = |xml: &str, element: &str| -> Vec<u64> {
        let prefix = q(&ns_prefix(xml, NS_PML).unwrap_or_default());
        let id_re = re(r#"\sid\s*=\s*["'](\d+)["']"#);
        re(&format!(r"<{prefix}{element}\b[^>]*>"))
            .find_iter(xml)
            .filter_map(|m| id_re.captures(m.as_str()).map(|c| c[1].parse::<u64>().unwrap_or(u64::MAX)))
            .collect()
    };
    let mut next_slide_id = ids_in(&pres, "sldId").into_iter().fold(255, u64::max).saturating_add(1);
    let mut next_master_id = ids_in(&pres, "sldMasterId").into_iter().fold(FIRST_MASTER_ID - 1, u64::max);
    let mut notes_master: Option<String> = None;
    for rel in base.pres_rels.clone() {
        if rel.external {
            continue;
        }
        let Some(part) = resolve_path(&pres_dir, &rel.target).and_then(|t| base.find_part(&t)) else { continue };
        if rel.kind_uri == rt_slide_master() {
            let xml = xml_text(&base.read(&part, budget, None)?);
            next_master_id = ids_in(&xml, "sldLayoutId").into_iter().fold(next_master_id, u64::max);
        } else if rel.kind_uri == rt_notes_master() {
            notes_master = Some(part);
        }
    }
    next_master_id = next_master_id.saturating_add(1);

    let mut warnings: Vec<&str> = Vec::new();
    let warn = |w: &'static str, warnings: &mut Vec<&str>| {
        if !warnings.contains(&w) {
            warnings.push(w);
        }
    };
    let mut new_slides: Vec<String> = Vec::new();
    let mut new_masters: Vec<String> = Vec::new();
    let mut new_notes_master_rid: Option<String> = None;
    let mut slide_count = base.slides.len();

    for (offset, deck) in rest.iter_mut().enumerate() {
        let d = offset + 1;
        let here = Some(d);
        if deck.slide_size != base.slide_size {
            warn(SLIDE_SIZE_DIFFERS, &mut warnings);
        }
        if deck.has_embedded_fonts {
            warn(FONTS_NOT_INCLUDED, &mut warnings);
        }

        // Source part → new name in the output. A part is named when first
        // reached, and copied when its turn in the queue comes.
        let mut renamed: Ordered<String> = Ordered::new();
        let mut queue: VecDeque<String> = VecDeque::new();
        let claim = |src: &str, renamed: &mut Ordered<String>, queue: &mut VecDeque<String>, used: &mut HashSet<String>| {
            if let Some(name) = renamed.get(src) {
                return name.clone();
            }
            let name = unique_name(src, used);
            renamed.set(src.to_string(), name.clone());
            queue.push_back(src.to_string());
            name
        };
        for slide in deck.slides.clone() {
            claim(&slide, &mut renamed, &mut queue, &mut used);
        }
        let deck_slides: HashSet<String> = deck.slides.iter().cloned().collect();

        while let Some(src) = queue.pop_front() {
            let dst = renamed.get(&src).expect("claimed").clone();
            let kind = content_type_of(&deck.types, &src).ok_or_else(|| stop(UNREADABLE, here))?;
            out.set(dst.clone(), Source::Copy(d, src.clone()));
            types.overrides.set(dst.to_lowercase(), (dst.clone(), kind));

            let Some(rels_name) = deck.find_part(&rels_path_of(&src)) else { continue };
            let mut rels: Vec<Rel> = Vec::new();
            for rel in parse_rels(&xml_text(&deck.read(&rels_name, budget, here)?)) {
                if rel.external {
                    rels.push(rel);
                    continue;
                }
                let kind = rel_kind(&rel.kind_uri);
                if kind == "comments" || kind == "commentauthors" {
                    // Comment authors live at presentation level, so comments can't come along.
                    warn(COMMENTS_REMOVED, &mut warnings);
                    continue;
                }
                let abs = resolve_path(dir_of(&src), &rel.target).ok_or_else(|| stop(UNREADABLE, here))?;
                let Some(part) = deck.find_part(&abs) else {
                    // Points at nothing in the original too; keep it pointing at nothing.
                    rels.push(Rel { target: format!("/{abs}"), ..rel });
                    continue;
                };
                let target = if kind == "slide" {
                    // A link to another slide: only safe if that slide is coming along too.
                    if !deck_slides.contains(&part) {
                        return Err(stop(UNSUPPORTED, here));
                    }
                    renamed.get(&part).expect("slides are claimed").clone()
                } else if kind == "notesmaster" {
                    // A presentation has at most one notes master; later notes share it.
                    if notes_master.is_none() {
                        let name = claim(&part, &mut renamed, &mut queue, &mut used);
                        let rid = next_rel_id(&pres_rels, &mut rel_ids);
                        pres_rels.push(Rel {
                            id: rid.clone(),
                            kind_uri: rt_notes_master(),
                            target: relative_path(&pres_dir, &name),
                            external: false,
                        });
                        new_notes_master_rid = Some(rid);
                        notes_master = Some(name);
                    }
                    notes_master.clone().expect("set above")
                } else {
                    claim(&part, &mut renamed, &mut queue, &mut used)
                };
                rels.push(Rel { target: relative_path(dir_of(&dst), &target), ..rel });
            }
            out.set(rels_path_of(&dst), Source::Data(build_rels(&rels)));
        }

        // Register this deck's slide masters, giving them and their layouts fresh ids.
        let id_attr = re(r#"(\sid\s*=\s*)(?:"\d+"|'\d+')"#);
        let pairs: Vec<(String, String)> = renamed.iter().map(|(s, d)| (s.clone(), d.clone())).collect();
        for (src, dst) in pairs {
            if content_type_of(&deck.types, &src).map(|t| t.to_lowercase()) != Some(CT_SLIDE_MASTER.into()) {
                continue;
            }
            let xml = xml_text(&deck.read(&src, budget, here)?);
            let master_id = next_master_id;
            next_master_id = next_master_id.saturating_add(1);
            let layout = re(&format!(r"<{}sldLayoutId\b[^>]*>", q(&ns_prefix(&xml, NS_PML).unwrap_or_default())));
            let xml = layout
                .replace_all(&xml, |c: &Captures| {
                    id_attr
                        .replace(&c[0], |m: &Captures| {
                            let id = next_master_id;
                            next_master_id = next_master_id.saturating_add(1);
                            format!("{}\"{id}\"", &m[1])
                        })
                        .into_owned()
                })
                .into_owned();
            if next_master_id > MAX_MASTER_ID {
                return Err(stop(UNSUPPORTED, here));
            }
            out.set(dst.clone(), Source::Data(xml.into_bytes()));
            let rid = next_rel_id(&pres_rels, &mut rel_ids);
            pres_rels.push(Rel { id: rid.clone(), kind_uri: rt_slide_master(), target: relative_path(&pres_dir, &dst), external: false });
            new_masters.push(format!(r#"<{} id="{master_id}" {r}:id="{rid}"/>"#, tag("sldMasterId")));
        }

        for slide in &deck.slides {
            if next_slide_id > MAX_SLIDE_ID {
                return Err(stop(UNSUPPORTED, here));
            }
            let rid = next_rel_id(&pres_rels, &mut rel_ids);
            let target = relative_path(&pres_dir, renamed.get(slide).expect("claimed"));
            pres_rels.push(Rel { id: rid.clone(), kind_uri: rt_slide(), target, external: false });
            new_slides.push(format!(r#"<{} id="{next_slide_id}" {r}:id="{rid}"/>"#, tag("sldId")));
            next_slide_id += 1;
        }
        slide_count += deck.slides.len();
    }

    let masters = new_masters.concat();
    pres = master_list_end.replace(&pres, |c: &Captures| format!("{masters}{}", &c[0])).into_owned();
    let slides = new_slides.concat();
    pres = slide_list_end.replace(&pres, |c: &Captures| format!("{slides}{}", &c[0])).into_owned();
    if let Some(rid) = &new_notes_master_rid {
        let list = format!(r#"<{}><{} {r}:id="{rid}"/></{}>"#, tag("notesMasterIdLst"), tag("notesMasterId"), tag("notesMasterIdLst"));
        pres = master_list_end.replace(&pres, |c: &Captures| format!("{}{list}", &c[0])).into_owned();
    }
    out.set(base.pres_path.clone(), Source::Data(pres.into_bytes()));
    let pres_rels_name = base.find_part(&rels_path_of(&base.pres_path)).unwrap_or_else(|| rels_path_of(&base.pres_path));
    out.set(pres_rels_name, Source::Data(build_rels(&pres_rels)));

    Ok((out, types, slide_count, warnings.into_iter().map(String::from).collect()))
}

/// Writes the zip: [Content_Types].xml first (as Office itself writes it),
/// then every entry. Unchanged parts are copied still compressed.
fn write(decks: &mut [Deck], out: &Ordered<Source>, types: &ContentTypes, out_path: &Path) -> zip::result::ZipResult<()> {
    let file = File::create(out_path)?;
    let mut zip = ZipWriter::new(BufWriter::new(file));
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .compression_level(Some(6));
    zip.start_file("[Content_Types].xml", options)?;
    zip.write_all(&build_content_types(types))?;
    for (name, source) in out.iter() {
        if name.to_lowercase() == "[content_types].xml" {
            continue;
        }
        match source {
            Source::Data(bytes) => {
                zip.start_file(name.as_str(), options.large_file(bytes.len() as u64 >= u32::MAX as u64))?;
                zip.write_all(bytes)?;
            }
            Source::Copy(d, src) => {
                let deck = &mut decks[*d];
                let i = deck.index[src];
                let entry = deck.zip.by_index_raw(i)?;
                zip.raw_copy_file_rename(entry, name.as_str())?;
            }
        }
    }
    zip.finish()?.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths() {
        assert_eq!(resolve_path("ppt/slides", "../media/a.png").as_deref(), Some("ppt/media/a.png"));
        assert_eq!(resolve_path("", "../x"), None);
        assert_eq!(resolve_path("ppt", "/ppt/x.xml").as_deref(), Some("ppt/x.xml"));
        assert_eq!(relative_path("ppt/slides", "ppt/media/a.png"), "../media/a.png");
        assert_eq!(relative_path("ppt", "ppt/slides/slide1.xml"), "slides/slide1.xml");
        assert_eq!(rels_path_of("ppt/presentation.xml"), "ppt/_rels/presentation.xml.rels");
        assert_eq!(safe_decode("a%20b"), "a b");
        assert_eq!(safe_decode("a%zz"), "a%zz");
    }

    #[test]
    fn names() {
        let mut used: HashSet<String> = ["ppt/slides/slide1.xml".to_string()].into_iter().collect();
        assert_eq!(unique_name("ppt/slides/slide1.xml", &mut used), "ppt/slides/slide2.xml");
        assert_eq!(unique_name("ppt/media/image 7.png", &mut used), "ppt/media/image1.png");
        assert_eq!(unique_name("ppt/x/.hidden", &mut used), "ppt/x/hidden1");
    }

    #[test]
    fn xml_helpers() {
        assert_eq!(unescape_xml("a &amp; &#65;&#x42; &lt;"), "a & AB <");
        let a = attributes(r#"<p:sldId id="256" r:id='rId2'/>"#);
        assert_eq!(a.get("id").map(String::as_str), Some("256"));
        assert_eq!(a.get("r:id").map(String::as_str), Some("rId2"));
        assert_eq!(ns_prefix(r#"<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">"#, NS_PML).as_deref(), Some("p"));
        assert_eq!(rel_kind("http://x/officeDocument"), "officedocument");
    }
}
