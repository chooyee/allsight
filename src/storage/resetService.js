import fs from "fs";
import path from "path";
import { clearGraphStorage } from "../graph/graphClient.js";
import { PATHS } from "../utils/config.js";

function removePath(targetPath, removedPaths) {
  if (!fs.existsSync(targetPath)) return;
  fs.rmSync(targetPath, { recursive: true, force: true });
  removedPaths.push(targetPath);
}

function recreateDir(dirPath, recreatedPaths) {
  fs.mkdirSync(dirPath, { recursive: true });
  recreatedPaths.push(dirPath);
}

export async function fullResetAllData() {
  const removedPaths = [];
  const recreatedPaths = [];

  await clearGraphStorage();
  removedPaths.push(PATHS.kuzuDb, `${PATHS.kuzuDb}.lock`, `${PATHS.kuzuDb}.wal`);

  removePath(PATHS.lanceDb, removedPaths);
  removePath(PATHS.banks, removedPaths);
  removePath(path.join(PATHS.vault, "views"), removedPaths);
  removePath(path.join(PATHS.root, "log"), removedPaths);

  recreateDir(path.dirname(PATHS.kuzuDb), recreatedPaths);
  recreateDir(PATHS.lanceDb, recreatedPaths);
  recreateDir(PATHS.banks, recreatedPaths);
  recreateDir(path.join(PATHS.vault, "views"), recreatedPaths);
  recreateDir(path.join(PATHS.root, "log"), recreatedPaths);

  return {
    ok: true,
    message: "Full reset completed. Graph, LanceDB, vault bank data, projections, and logs were cleared.",
    removedPaths,
    recreatedPaths,
  };
}