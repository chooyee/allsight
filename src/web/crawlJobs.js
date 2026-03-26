import { runCrawlSession } from "../ingestion/crawlAgent.js";
import { runOsintSession } from "../ingestion/osintAgent.js";
import { crawlLog, crawlError } from "../utils/crawlLogger.js";

const INITIAL_JOB_STATE = {
  status: "idle",
  jobId: null,
  startedAt: null,
  endedAt: null,
  config: null,
  result: null,
  error: null,
};

let crawlJob = { ...INITIAL_JOB_STATE };
let osintJob = { ...INITIAL_JOB_STATE };

function snapshot(job) {
  return JSON.parse(JSON.stringify(job));
}

export function getCrawlJobStatus() {
  return snapshot(crawlJob);
}

export function getOsintJobStatus() {
  return snapshot(osintJob);
}

export async function startCrawlJob({ startUrls, maxSteps, delayMs }) {
  crawlLog("crawlJobs", "startCrawlJob invoked", { startUrls, maxSteps, delayMs });

  if (crawlJob.status === "running") {
    crawlLog("crawlJobs", "BLOCKED — a crawl job is already running", { jobId: crawlJob.jobId });
    throw new Error("A crawl job is already running.");
  }

  const jobId = `crawl-${Date.now()}`;
  crawlJob = {
    status: "running",
    jobId,
    startedAt: new Date().toISOString(),
    endedAt: null,
    config: { startUrls, maxSteps, delayMs },
    result: null,
    error: null,
  };
  crawlLog("crawlJobs", `Job ${jobId} created — spawning runCrawlSession in background`);

  runCrawlSession(startUrls, { maxSteps, delayMs })
    .then((result) => {
      crawlJob.status = "completed";
      crawlJob.endedAt = new Date().toISOString();
      crawlJob.result = {
        articles: result.articles,
        alerts: result.alerts,
        log: result.log.slice(-30),
      };
      crawlLog("crawlJobs", `Job ${jobId} COMPLETED`, {
        articlesCount: result.articles.length,
        alertsCount: result.alerts.length,
        logEntries: result.log.length,
      });
    })
    .catch((error) => {
      crawlJob.status = "failed";
      crawlJob.endedAt = new Date().toISOString();
      crawlJob.error = error.message;
      crawlError("crawlJobs", `Job ${jobId} FAILED`, { message: error.message, stack: error.stack });
    });

  return snapshot(crawlJob);
}

export async function startOsintJob({ targetBank, startUrls, maxSteps, delayMs }) {
  crawlLog("crawlJobs", "startOsintJob invoked", { targetBank, startUrls, maxSteps, delayMs });

  if (osintJob.status === "running") {
    crawlLog("crawlJobs", "BLOCKED — an OSINT job is already running", { jobId: osintJob.jobId });
    throw new Error("An OSINT job is already running.");
  }

  const jobId = `osint-${Date.now()}`;
  osintJob = {
    status: "running",
    jobId,
    startedAt: new Date().toISOString(),
    endedAt: null,
    config: { targetBank, startUrls, maxSteps, delayMs },
    result: null,
    error: null,
  };
  crawlLog("crawlJobs", `OSINT Job ${jobId} created — spawning runOsintSession in background`);

  runOsintSession(targetBank, startUrls, { maxSteps, delayMs })
    .then((result) => {
      osintJob.status = "completed";
      osintJob.endedAt = new Date().toISOString();
      osintJob.result = {
        articles: result.articles,
        intel: result.intel,
        log: result.log.slice(-30),
      };
      crawlLog("crawlJobs", `OSINT Job ${jobId} COMPLETED`, {
        articlesCount: result.articles.length,
        personnelCount: result.intel.personnel.length,
        partnersCount: result.intel.partners.length,
        logEntries: result.log.length,
      });
    })
    .catch((error) => {
      osintJob.status = "failed";
      osintJob.endedAt = new Date().toISOString();
      osintJob.error = error.message;
      crawlError("crawlJobs", `OSINT Job ${jobId} FAILED`, { message: error.message, stack: error.stack });
    });

  return snapshot(osintJob);
}
