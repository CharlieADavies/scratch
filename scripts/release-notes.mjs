// Turn an install guide into the notes of one release.
//
//   node scripts/release-notes.mjs <guide.md> <zip name> <tag>   (writes to stdout)
//
// Relative image paths do not resolve in a release body. Pinning them to this commit
// keeps the pictures in old releases working. The guide's download link goes to the
// latest release in the repo; in the notes it goes to this release's own zip.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [guidePath, zip, tag] = process.argv.slice(2);
const { GITHUB_REPOSITORY, GITHUB_SHA } = process.env;
const guideDir = dirname(guidePath);
const raw = `https://raw.githubusercontent.com/${GITHUB_REPOSITORY}/${GITHUB_SHA}/${guideDir}/`;
const relativeImage = /(\]\(|(?:src|href)=["'])(?![a-z]+:)([^)"'\s]+\.(?:png|jpe?g|gif|webp|svg))/gi;

const releases = `https://github.com/${GITHUB_REPOSITORY}/releases`;
const latestZip = `${releases}/latest/download/${zip}`;

const guide = readFileSync(guidePath, "utf8");
if (!guide.includes(latestZip)) {
  console.error(`::error file=${guidePath}::${guidePath} has no download link to ${latestZip}`);
  process.exitCode = 1;
}
const notes = guide
  .replaceAll(latestZip, `${releases}/download/${tag}/${zip}`)
  .replace(relativeImage, (_, before, image) => {
    if (!existsSync(join(guideDir, image))) {
      console.error(`::error file=${guidePath}::${guidePath} uses ${image}, but ${join(guideDir, image)} is not in this commit`);
      process.exitCode = 1;
    }
    return before + new URL(image, raw).href;
  });
process.stdout.write(notes);
