import { and, desc, eq, lt, ne, or } from "drizzle-orm";
import type { LocalDatabase } from "../../runtime/actions";
import { compareProcessingPriority } from "../../shared/processing-priority";
import { parsedDirectorReference } from "../../shared/director-reference";
import type { ReviewMailbox } from "../../shared/review-mailbox";
import { locateTextAnchor, normalizeScript, textNoteStateSchema } from "../../shared/text-review";
import { annotationOut, parsedAnnotationResources } from "./actions/lib/run";
import * as schema from "./schema";

export function readReviewMailbox(db: LocalDatabase<typeof schema>): ReviewMailbox {
  const { annotations, annotationComments, projects, projectVersions, runs, scenes, textReviewNotes } = schema;
  const pendingVideo = or(eq(annotations.status, "open"), lt(annotations.handledReqVersion, annotations.reqVersion));
  const video = db.select({ note: annotations, name: projects.name, runTitle: runs.title }).from(annotations)
    .innerJoin(projects, eq(annotations.projectId, projects.id))
    .innerJoin(runs, eq(annotations.runId, runs.id))
    .where(pendingVideo).all();
  const lastReplies = new Map<number, { author: string; body: string }>();
  if (video.length) {
    const replies = db.select({ id: annotationComments.annotationId, author: annotationComments.author, body: annotationComments.body })
      .from(annotationComments).innerJoin(annotations, eq(annotationComments.annotationId, annotations.id))
      .where(and(pendingVideo, eq(annotationComments.kind, "note"), eq(annotationComments.reqVersion, annotations.reqVersion)))
      .orderBy(desc(annotationComments.id)).all();
    for (const { id, ...reply } of replies) if (!lastReplies.has(id)) lastReplies.set(id, reply);
  }
  type Project = ReviewMailbox["projects"][number];
  type Item = Project["items"][number];
  const grouped = new Map<number, Project>();
  const append = (project_id: number, name: string, item: Item) => {
    let project = grouped.get(project_id);
    if (!project) {
      project = { project_id, name, items: [] };
      grouped.set(project_id, project);
    }
    project.items.push(item);
  };
  const ordered = video.map(({ note, name, runTitle }) => ({ note: annotationOut(note), name, runTitle }));
  ordered.sort((a, b) =>
    compareProcessingPriority({ stage: "annotation", blocking: a.note.blocking }, { stage: "annotation", blocking: b.note.blocking })
    || b.note.created_at.localeCompare(a.note.created_at) || b.note.id - a.note.id);
  for (const { note, name, runTitle } of ordered) {
    append(note.project_id, name, {
      source: "video", id: note.id, version: note.req_version, text: note.text, at: note.created_at,
      run_id: note.run_id, run_title: runTitle, batch_id: note.batch_id, address: note.address,
      frame: note.anchor?.frame ?? note.audio_anchor?.frame ?? null,
      media_time: note.anchor?.media_time ?? null,
      prompt: note.prompt, skill_id: note.skill_id, design_resources: note.design_resources,
      reply: lastReplies.get(note.id), href: "/?module=runs&run=" + note.run_id + "&annotation=" + note.id,
    });
  }

  const text = db.select({ id: textReviewNotes.id, projectId: textReviewNotes.projectId, state: textReviewNotes.stateJson, name: projects.name })
    .from(textReviewNotes).innerJoin(projects, eq(textReviewNotes.projectId, projects.id))
    .orderBy(desc(textReviewNotes.id)).all();
  const latest = new Map<number, { id: number; script: string } | undefined>();
  for (const row of text) {
    const note = textNoteStateSchema.parse(JSON.parse(row.state));
    if (note.resolved || note.transition) continue;
    if (!latest.has(row.projectId)) {
      const version = db.select({ id: projectVersions.id, script: projectVersions.script }).from(projectVersions)
        .where(eq(projectVersions.projectId, row.projectId)).orderBy(desc(projectVersions.versionNo), desc(projectVersions.id)).get();
      latest.set(row.projectId, version && { id: version.id, script: normalizeScript(version.script) });
    }
    const version = latest.get(row.projectId);
    append(row.projectId, row.name, {
      source: "text", id: row.id, version: note.revision, text: note.text, at: note.at,
      quote: note.anchor.quote, version_id: note.anchor.version_id,
      location: version ? locateTextAnchor(note.anchor, version.script, version.id) : { status: "orphaned", start: null, end: null },
      references: note.references, reply: note.replies.at(-1),
      href: "/?module=projects&project=" + row.projectId,
    });
  }
  const storyboard = db.select({
    id: scenes.id, projectId: scenes.projectId, title: scenes.title, note: scenes.directorNote,
    reference: scenes.directorReferenceJson, sounds:scenes.directorSoundResourcesJson, at: scenes.updatedAt, name: projects.name,
  }).from(scenes).innerJoin(projects,eq(scenes.projectId,projects.id))
    .where(or(ne(scenes.directorNote,""),ne(scenes.directorSoundResourcesJson,"[]"))).orderBy(desc(scenes.updatedAt),desc(scenes.id)).all();
  for(const row of storyboard) {
    const note=row.note.trim();
    const sounds=parsedAnnotationResources(row.sounds);
    if(!note&&!sounds.length)continue;
    const reference=parsedDirectorReference(row.reference);
    // This source has a single durable note slot per scene, not a run requirement or a note revision history.
    append(row.projectId,row.name,{
      source:"storyboard",id:row.id,scene_id:row.id,scene_title:row.title,
      version:1,text:note,at:row.at.toISOString(),href:"/?module=plan&project="+row.projectId+"&scene="+row.id,
      ...(reference&&{director_reference:reference}),
      ...(sounds.length&&{sound_resources:sounds}),
    });
  }
  return { projects: [...grouped.values()] };
}
