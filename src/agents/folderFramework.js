import fs from "fs";
import path from "path";
import { PATHS } from "../utils/config.js";

const ROOT_INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md", "copilot-instructions.md"];

function toRelativePath(filePath) {
  return path.relative(PATHS.root, filePath).split(path.sep).join("/");
}

function readIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, "utf-8").trim();
}

export function loadSkillDocument(skillName, fileName) {
  const filePath = path.join(PATHS.skills, skillName, fileName);
  const content = readIfExists(filePath);

  if (!content) return null;

  return {
    path: toRelativePath(filePath),
    content,
  };
}

export function loadRootIdentity() {
  for (const fileName of ROOT_INSTRUCTION_FILES) {
    const filePath = path.join(PATHS.root, fileName);
    const content = readIfExists(filePath);
    if (content) {
      return { path: toRelativePath(filePath), content };
    }
  }

  return null;
}

export function loadContextInstructions(contextDirs = []) {
  const seen = new Set();
  const contexts = [];

  for (const dirPath of contextDirs) {
    const filePath = path.join(dirPath, "CONTEXT.md");
    const content = readIfExists(filePath);
    if (!content) continue;

    const relativePath = toRelativePath(filePath);
    if (seen.has(relativePath)) continue;
    seen.add(relativePath);
    contexts.push({ path: relativePath, content });
  }

  return contexts;
}

export function loadSkillInstructions(skillNames = []) {
  const skills = [];

  for (const skillName of skillNames) {
    const skillDir = path.join(PATHS.skills, skillName);
    const skillPath = path.join(skillDir, "SKILL.md");
    const content = readIfExists(skillPath);

    if (!content) continue;

    const scripts = fs
      .readdirSync(skillDir)
      .filter((entry) => /\.(js|mjs|cjs|py|sh|ps1)$/i.test(entry))
      .map((entry) => toRelativePath(path.join(skillDir, entry)));

    skills.push({
      name: skillName,
      path: toRelativePath(skillPath),
      content,
      scripts,
    });
  }

  return skills;
}

export function renderInstructionBundle({ identity, contexts, skills }) {
  const sections = [];

  if (identity) {
    sections.push(`## Root Identity\nSource: ${identity.path}\n\n${identity.content}`);
  }

  for (const context of contexts) {
    sections.push(`## Workspace Context\nSource: ${context.path}\n\n${context.content}`);
  }

  for (const skill of skills) {
    const scriptList = skill.scripts.length > 0
      ? `\n\nTool Scripts:\n${skill.scripts.map((scriptPath) => `- ${scriptPath}`).join("\n")}`
      : "";
    sections.push(`## Skill\nSource: ${skill.path}\n\n${skill.content}${scriptList}`);
  }

  return sections.join("\n\n").trim();
}

export function loadInstructionBundle({ contextDirs = [], skillNames = [] } = {}) {
  return {
    identity: loadRootIdentity(),
    contexts: loadContextInstructions(contextDirs),
    skills: loadSkillInstructions(skillNames),
  };
}