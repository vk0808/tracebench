//! Sampling: the engine, process trees and per-device details.
pub mod details;
pub mod proctree;
mod engine;
#[cfg(not(windows))]
mod procfs;

pub use engine::*;
