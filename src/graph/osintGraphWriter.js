import { query, initGraph } from "./graphClient.js";
import { slugify } from "../utils/config.js";
import { crawlLog, crawlError } from "../utils/crawlLogger.js";

/**
 * Store OSINT intelligence in KuzuDB, linking all entities to the target institution.
 *
 * @param {string} targetBank — Bank name (must match an existing Institution node)
 * @param {object} intel — { personnel: [], partners: [], subsidiaries: [], events: [] }
 * @param {string} [sourceUrl] — Source article URL for provenance
 */
export async function storeOsintIntel(targetBank, intel, sourceUrl = "") {
  await initGraph();
  const now = new Date().toISOString();
  const instId = `inst-${slugify(targetBank)}`;

  // Ensure institution exists
  await query(
    `MERGE (i:Institution {institution_id: $id})
     ON CREATE SET i.name = $name, i.country = '', i.dsib_status = ''`,
    { id: instId, name: targetBank }
  );

  // Personnel
  for (const p of intel.personnel) {
    const pid = `personnel-${slugify(p.name)}`;
    try {
      await query(
        `MERGE (n:Personnel {personnel_id: $id})
         ON CREATE SET n.name = $name, n.role = $role, n.context = $context, n.source_url = $url, n.discovered_at = $ts
         ON MATCH SET n.role = $role, n.context = $context, n.source_url = $url`,
        { id: pid, name: p.name, role: p.role || "", context: p.context || "", url: sourceUrl, ts: now }
      );
      await query(
        `MATCH (i:Institution {institution_id: $instId}), (p:Personnel {personnel_id: $pid})
         MERGE (i)-[:HAS_PERSONNEL]->(p)`,
        { instId, pid }
      );
    } catch (err) {
      crawlError("osintGraphWriter", `Failed to write personnel: ${p.name}`, { message: err.message });
    }
  }

  // Partners
  for (const p of intel.partners) {
    const pid = `partner-${slugify(p.name)}`;
    try {
      await query(
        `MERGE (n:Partner {partner_id: $id})
         ON CREATE SET n.name = $name, n.relationship = $rel, n.context = $context, n.source_url = $url, n.discovered_at = $ts
         ON MATCH SET n.relationship = $rel, n.context = $context, n.source_url = $url`,
        { id: pid, name: p.name, rel: p.relationship || "", context: p.context || "", url: sourceUrl, ts: now }
      );
      await query(
        `MATCH (i:Institution {institution_id: $instId}), (p:Partner {partner_id: $pid})
         MERGE (i)-[:HAS_PARTNER]->(p)`,
        { instId, pid }
      );
    } catch (err) {
      crawlError("osintGraphWriter", `Failed to write partner: ${p.name}`, { message: err.message });
    }
  }

  // Subsidiaries
  for (const s of intel.subsidiaries) {
    const sid = `subsidiary-${slugify(s.name)}`;
    try {
      await query(
        `MERGE (n:Subsidiary {subsidiary_id: $id})
         ON CREATE SET n.name = $name, n.type = $type, n.context = $context, n.source_url = $url, n.discovered_at = $ts
         ON MATCH SET n.type = $type, n.context = $context, n.source_url = $url`,
        { id: sid, name: s.name, type: s.type || "", context: s.context || "", url: sourceUrl, ts: now }
      );
      await query(
        `MATCH (i:Institution {institution_id: $instId}), (s:Subsidiary {subsidiary_id: $sid})
         MERGE (i)-[:HAS_SUBSIDIARY]->(s)`,
        { instId, sid }
      );
    } catch (err) {
      crawlError("osintGraphWriter", `Failed to write subsidiary: ${s.name}`, { message: err.message });
    }
  }

  // Events
  for (const e of intel.events) {
    const eid = `osint-event-${slugify(e.summary?.slice(0, 40) || e.type)}-${Date.now()}`;
    try {
      await query(
        `MERGE (n:OsintEvent {osint_event_id: $id})
         ON CREATE SET n.type = $type, n.summary = $summary, n.source_url = $url, n.discovered_at = $ts`,
        { id: eid, type: e.type || "", summary: e.summary || "", url: sourceUrl, ts: now }
      );
      await query(
        `MATCH (i:Institution {institution_id: $instId}), (e:OsintEvent {osint_event_id: $eid})
         MERGE (i)-[:HAS_OSINT_EVENT]->(e)`,
        { instId, eid }
      );
    } catch (err) {
      crawlError("osintGraphWriter", `Failed to write event: ${e.type}`, { message: err.message });
    }
  }

  const total = intel.personnel.length + intel.partners.length + intel.subsidiaries.length + intel.events.length;
  crawlLog("osintGraphWriter", `Stored ${total} OSINT entities for ${targetBank} in Kuzu`);
  return { stored: total };
}
