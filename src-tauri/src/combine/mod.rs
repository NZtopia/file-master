//! Combine: merging PDFs or PowerPoint files, from and to disk.

use std::path::Path;

use serde::{Deserialize, Serialize};

pub mod pdf;
pub mod pptx;

/// Biggest file any tool accepts: 1 GB (1,073,741,824 bytes), as on the site.
pub const MAX_FILE_BYTES: u64 = 1024 * 1024 * 1024;
pub const MAX_FILES: usize = 50;

/// Why combining (or reading one file) failed, worded for the user. Never
/// contains a file name: the page adds a display-safe one using `index`.
#[derive(Debug, Serialize)]
pub struct Failure {
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<usize>,
}

impl Failure {
    pub fn new(message: &str, index: Option<usize>) -> Self {
        Self { message: message.to_string(), index }
    }
    fn too_many_files() -> Self {
        Self::new(&format!("You can combine up to {MAX_FILES} files at once."), None)
    }
    fn file_too_large(index: Option<usize>) -> Self {
        Self::new("This file is over the 1 GB limit.", index)
    }
    fn total_too_large(max: u64) -> Self {
        let gb = max / (1024 * 1024 * 1024);
        Self::new(&format!("These files add up to more than {gb} GB. Remove some and try again."), None)
    }
}

#[derive(Debug, Serialize)]
pub struct Merged {
    /// Pages or slides in the result.
    pub count: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Pdf,
    Pptx,
}

impl Kind {
    pub fn extension(self) -> &'static str {
        match self {
            Kind::Pdf => "pdf",
            Kind::Pptx => "pptx",
        }
    }

    pub fn inspect(self, path: &Path) -> Result<usize, Failure> {
        match self {
            Kind::Pdf => pdf::inspect(path),
            Kind::Pptx => pptx::inspect(path),
        }
    }

    /// Merges into `out_path`, writing a temporary file first so a failure
    /// never leaves a half-written file (or destroys one being replaced).
    pub fn merge(self, inputs: &[&Path], out_path: &Path) -> Result<Merged, Failure> {
        let mut tmp = out_path.as_os_str().to_owned();
        tmp.push(".filemaster-tmp");
        let tmp = std::path::PathBuf::from(tmp);
        let result = match self {
            Kind::Pdf => pdf::merge(inputs, &tmp),
            Kind::Pptx => pptx::merge(inputs, &tmp),
        };
        match result {
            Ok(merged) => match std::fs::rename(&tmp, out_path) {
                Ok(()) => Ok(merged),
                Err(_) => {
                    let _ = std::fs::remove_file(&tmp);
                    Err(Failure::new("The combined file couldn't be saved there. Try another folder.", None))
                }
            },
            Err(failure) => {
                let _ = std::fs::remove_file(&tmp);
                Err(failure)
            }
        }
    }
}
