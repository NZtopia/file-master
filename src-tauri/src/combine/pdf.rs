//! Combining PDFs. A port of lib/pdf/merge.ts (same rules and messages),
//! reading from and writing to disk.
//!
//! Like pdf-lib's copyPages, each page and everything it uses (content,
//! fonts, images, annotations...) is copied unchanged under new object
//! numbers into one new document. Settings a page inherits from its page
//! tree (resources, page size, crop box, rotation) are written onto the page
//! itself, so nothing changes when it gets its new parent. As before,
//! document-level structure (bookmarks / outline, fillable form fields) may
//! not survive the merge.

use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use lopdf::{dictionary, Dictionary, Document, Object, ObjectId};

use super::{Failure, Merged, MAX_FILES, MAX_FILE_BYTES};

/// Combined input size. Each document is held in memory while its pages
/// are copied, and the merged result until it's written.
pub const MAX_TOTAL_BYTES: u64 = 2 * 1024 * 1024 * 1024;

const NO_FILES: &str = "Add at least two PDFs to combine.";
const ENCRYPTED: &str = "This PDF is password-protected, so it can't be combined.";
const NO_PAGES: &str = "This PDF has no pages.";
const UNREADABLE: &str = "This PDF couldn't be read. It may be damaged.";
const MERGE_FAILED: &str = "Something went wrong while combining. Please try again.";

/// Page settings a page may inherit from its parents in the page tree.
const INHERITED: [&[u8]; 4] = [b"Resources", b"MediaBox", b"CropBox", b"Rotate"];

fn open(path: &Path, index: Option<usize>) -> Result<Document, Failure> {
    let doc = Document::load(path).map_err(|_| Failure::new(UNREADABLE, index))?;
    // lopdf opens files with an empty password by itself; like the website,
    // password-protected files are refused rather than unlocked.
    if doc.was_encrypted() || doc.is_encrypted() {
        return Err(Failure::new(ENCRYPTED, index));
    }
    if doc.get_pages().is_empty() {
        return Err(Failure::new(NO_PAGES, index));
    }
    Ok(doc)
}

/// Reads one PDF's page count (also catches password-protected / damaged files early).
pub fn inspect(path: &Path) -> Result<usize, Failure> {
    Ok(open(path, None)?.get_pages().len())
}

/// Merges PDFs, in the given order, into one new document at `out_path`.
pub fn merge(paths: &[&Path], out_path: &Path) -> Result<Merged, Failure> {
    if paths.len() < 2 {
        return Err(Failure::new(NO_FILES, None));
    }
    if paths.len() > MAX_FILES {
        return Err(Failure::too_many_files());
    }
    let mut total = 0u64;
    for (i, path) in paths.iter().enumerate() {
        let size = std::fs::metadata(path).map_err(|_| Failure::new(UNREADABLE, Some(i)))?.len();
        if size > MAX_FILE_BYTES {
            return Err(Failure::file_too_large(Some(i)));
        }
        total += size;
    }
    if total > MAX_TOTAL_BYTES {
        return Err(Failure::total_too_large(MAX_TOTAL_BYTES));
    }

    let mut out = Document::with_version("1.7");
    let pages_id = out.new_object_id();
    let mut kids: Vec<Object> = Vec::new();

    for (i, path) in paths.iter().enumerate() {
        let mut src = open(path, Some(i))?;
        let page_ids: Vec<ObjectId> = src.get_pages().into_values().collect();
        // Work out each page's full settings before objects start moving out of `src`.
        let mut pages: HashMap<ObjectId, Dictionary> = HashMap::new();
        for &id in &page_ids {
            let page = flattened_page(&src, id).map_err(|_| Failure::new(UNREADABLE, Some(i)))?;
            pages.insert(id, page);
        }
        let mut copier = Copier::default();
        for &id in &page_ids {
            kids.push(Object::Reference(copier.new_id(&mut out, id)));
        }
        while let Some(old) = copier.queue.pop() {
            let new = copier.map[&old];
            let object = match pages.remove(&old) {
                Some(mut page) => {
                    page.set("Parent", pages_id);
                    Object::Dictionary(page)
                }
                // Moved, not cloned: each object is copied once, and moving
                // keeps memory to one copy of the document at a time.
                None => match src.objects.remove(&old) {
                    Some(Object::Dictionary(mut dict)) if is_page(&dict) => {
                        // A page reached some other way (e.g. a link): pdf-lib
                        // copies it without its old parent, so we do too.
                        dict.remove(b"Parent");
                        Object::Dictionary(dict)
                    }
                    Some(object) => object,
                    None => Object::Null, // points at nothing in the original too
                },
            };
            let object = copier.rewrite(&mut out, object);
            out.objects.insert(new, object);
        }
    }

    let count = kids.len();
    out.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => count as i64 }),
    );
    let catalog_id = out.add_object(dictionary! { "Type" => "Catalog", "Pages" => pages_id });
    let now = Object::string_literal(pdf_date_now());
    let info_id = out.add_object(dictionary! {
        "Producer" => Object::string_literal("FileMaster"),
        "Creator" => Object::string_literal("FileMaster"),
        "CreationDate" => now.clone(),
        "ModDate" => now,
    });
    out.trailer.set("Root", catalog_id);
    out.trailer.set("Info", info_id);

    save(&mut out, out_path).map_err(|_| Failure::new(MERGE_FAILED, None))?;
    Ok(Merged { count, warnings: Vec::new() })
}

fn save(doc: &mut Document, path: &Path) -> std::io::Result<()> {
    let mut writer = BufWriter::new(File::create(path)?);
    // Object streams and cross-reference streams, as pdf-lib writes.
    doc.save_modern(&mut writer).map_err(std::io::Error::other)?;
    writer.flush()
}

fn is_page(dict: &Dictionary) -> bool {
    dict.get(b"Type").and_then(Object::as_name).is_ok_and(|n| n == b"Page")
}

/// The page's dictionary with inherited settings filled in and no parent.
fn flattened_page(doc: &Document, id: ObjectId) -> lopdf::Result<Dictionary> {
    let mut page = doc.get_dictionary(id)?.clone();
    let mut parent = page.get(b"Parent").and_then(Object::as_reference).ok();
    let mut seen = HashSet::new();
    while let Some(parent_id) = parent {
        if !seen.insert(parent_id) {
            break; // a loop in a damaged page tree
        }
        let Ok(node) = doc.get_dictionary(parent_id) else { break };
        for key in INHERITED {
            if !page.has(key) {
                if let Ok(value) = node.get(key) {
                    page.set(key, value.clone());
                }
            }
        }
        parent = node.get(b"Parent").and_then(Object::as_reference).ok();
    }
    page.remove(b"Parent");
    Ok(page)
}

/// Gives each object of one source document a new number in the output.
#[derive(Default)]
struct Copier {
    map: HashMap<ObjectId, ObjectId>,
    queue: Vec<ObjectId>,
}

impl Copier {
    fn new_id(&mut self, out: &mut Document, old: ObjectId) -> ObjectId {
        if let Some(&id) = self.map.get(&old) {
            return id;
        }
        let id = out.new_object_id();
        self.map.insert(old, id);
        self.queue.push(old);
        id
    }

    /// Points every reference inside `object` at the copies (queuing them).
    fn rewrite(&mut self, out: &mut Document, object: Object) -> Object {
        match object {
            Object::Reference(old) => Object::Reference(self.new_id(out, old)),
            Object::Array(items) => Object::Array(items.into_iter().map(|o| self.rewrite(out, o)).collect()),
            Object::Dictionary(dict) => Object::Dictionary(self.rewrite_dict(out, dict)),
            Object::Stream(mut stream) => {
                stream.dict = self.rewrite_dict(out, std::mem::take(&mut stream.dict));
                Object::Stream(stream)
            }
            other => other,
        }
    }

    fn rewrite_dict(&mut self, out: &mut Document, dict: Dictionary) -> Dictionary {
        let mut result = Dictionary::new();
        for (key, value) in dict.into_iter() {
            let value = self.rewrite(out, value);
            result.set(key, value);
        }
        result
    }
}

/// The current time as a PDF date, e.g. "D:20261201103000Z".
fn pdf_date_now() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!(
        "D:{year:04}{month:02}{day:02}{:02}{:02}{:02}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

#[cfg(test)]
mod tests {
    #[test]
    fn date_format() {
        let d = super::pdf_date_now();
        assert!(d.starts_with("D:20") && d.ends_with('Z') && d.len() == 17, "{d}");
    }
}
