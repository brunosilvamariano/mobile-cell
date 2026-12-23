import { copyFile, mkdir } from "node:fs/promises";

// Build artifact only: the preview always uses the storefront stylesheet itself.
const source = new URL("../src/styles/store.css", import.meta.url);
const directory = new URL("../public/", import.meta.url);
const target = new URL("../public/storefront-preview.css", import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(source, target);
console.log("Storefront preview stylesheet prepared.");
