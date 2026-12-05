// Refuses to deploy the site without its labs. Their content is a private repo, checked out
// at frontend/private/ (src/lib/labs.ts). A clone of the public repo lacks it, and a deploy
// from one would take the labs off the site. To deploy a copy without labs on purpose, set
// ARCOSMOS_DEPLOY_WITHOUT_LABS=1.
import { existsSync, readdirSync } from "node:fs";

const dir = new URL("../private/labs/", import.meta.url);
const labs = existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/lab.ts`, dir)))
      .map((entry) => entry.name)
  : [];

if (labs.length > 0) {
  console.log(`Labs: ${labs.join(", ")}`);
} else if (process.env.ARCOSMOS_DEPLOY_WITHOUT_LABS === "1") {
  console.log("Deploying without labs (ARCOSMOS_DEPLOY_WITHOUT_LABS=1).");
} else {
  console.error(
    "frontend/private/labs/ has no labs: the private repo isn't checked out there, and this " +
      "deploy would take the labs off the site. Clone it to frontend/private/, or set " +
      "ARCOSMOS_DEPLOY_WITHOUT_LABS=1 to deploy without them.",
  );
  process.exit(1);
}
