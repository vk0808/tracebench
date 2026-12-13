fn main() {
    println!("cargo:rerun-if-changed=assets/tracebench.ico");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    // version numbers come from Cargo.toml
    let mut resource = winresource::WindowsResource::new();
    resource
        .set_icon("assets/tracebench.ico")
        .set("ProductName", "TraceBench")
        .set("FileDescription", "TraceBench");
    if let Err(e) = resource.compile() {
        println!("cargo:warning=no version resource in the executable: {e}");
    }
}
