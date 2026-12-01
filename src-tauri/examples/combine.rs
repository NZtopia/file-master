//! Runs Combine from the command line, for testing (not part of the app):
//!   cargo run --release --example combine -- inspect pdf|pptx <file>
//!   cargo run --release --example combine -- merge pdf|pptx <out> <in>...
//! Prints JSON: {"ok":true,...} or {"ok":false,"message":...,"index":...}.

use std::path::Path;

use filemaster_lib::combine::Kind;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let kind = match args.get(1).map(String::as_str) {
        Some("pdf") => Kind::Pdf,
        Some("pptx") => Kind::Pptx,
        _ => usage(),
    };
    let quote = |s: &str| format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""));
    let failure = |f: filemaster_lib::combine::Failure| {
        let index = f.index.map_or("null".to_string(), |i| i.to_string());
        println!("{{\"ok\":false,\"message\":{},\"index\":{index}}}", quote(&f.message));
    };
    match args.first().map(String::as_str) {
        Some("inspect") if args.len() == 3 => match kind.inspect(Path::new(&args[2])) {
            Ok(count) => println!("{{\"ok\":true,\"count\":{count}}}"),
            Err(f) => failure(f),
        },
        Some("merge") if args.len() >= 4 => {
            let inputs: Vec<&Path> = args[3..].iter().map(Path::new).collect();
            match kind.merge(&inputs, Path::new(&args[2])) {
                Ok(m) => {
                    let warnings: Vec<String> = m.warnings.iter().map(|w| quote(w)).collect();
                    println!("{{\"ok\":true,\"count\":{},\"warnings\":[{}]}}", m.count, warnings.join(","));
                }
                Err(f) => failure(f),
            }
        }
        _ => usage(),
    }
}

fn usage() -> ! {
    eprintln!("usage: combine inspect pdf|pptx <file> | combine merge pdf|pptx <out> <in>...");
    std::process::exit(2);
}
