import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Step } from "@/lib/lesson";
import { coverScene, lessonLinks } from "@/lib/lessons";
import { frameScene, restPoses, type Pose, type Scene } from "@/lib/scene";
import { buildBackendLesson } from "./backend-lessons/builder";
import { cloudAiSystemBlueprints } from "./backend-lessons/cloud-ai-systems";
import { securityBlueprints } from "./backend-lessons/security";

function covers(p: Pose, [x, y, z]: number[]) {
  const enter = Math.max(p.x - x, p.y - y, p.z - z, 0.001);
  const leave = Math.min(p.x + p.w - x, p.y + p.d - y, p.z + p.h - z);
  return enter < leave;
}

export function hiddenTexts(scene: Scene) {
  const poses = restPoses(scene);
  const blocks = scene.entities.filter((e) => e.kind === "block");
  return blocks
    .filter((block) => {
      if (!block.text) return false;
      const p = poses.get(block.id)!;
      const reach = block.text.length > 1 ? 0.27 : 0.12;
      return [-reach, 0, reach].some((offset) =>
        blocks.some((other) => other !== block && covers(poses.get(other.id)!, [p.x + p.w / 2 + offset, p.y + p.d / 2, p.z + p.h])),
      );
    })
    .map((block) => block.text);
}

export function isJoined(scene: Scene, from: string, to: string) {
  const reached = new Set([from]);
  for (const id of reached) {
    for (const e of scene.entities) {
      if (e.kind === "arrow" && e.from === id) reached.add(e.to);
      if (e.kind === "arrow" && e.to === id) reached.add(e.from);
    }
  }
  return reached.has(to);
}

const sqlLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;
const sqlArray = (items: string[]) => `array[${items.map(sqlLiteral).join(", ")}]::text[]`;
const sqlJsonb = (value: unknown) => `${sqlLiteral(JSON.stringify(value))}::jsonb`;

export function buildBackendLessons() {
  const blueprints = [...securityBlueprints, ...cloudAiSystemBlueprints];
  const existingPaths = new Set(lessonLinks.map((l) => l.path));
  const seenPaths = new Set<string>(existingPaths);
  const errors: string[] = [];

  const rows = blueprints.map((bp, index) => {
    const path = `/${bp.subject}/${bp.slug}`;
    if (seenPaths.has(path)) errors.push(`Duplicate lesson path: ${path}`);
    seenPaths.add(path);

    const builtLesson = buildBackendLesson(bp);
    const { lesson } = builtLesson;

    if (!/^[a-z0-9-]+$/.test(lesson.slug)) errors.push(`Bad slug: ${lesson.slug}`);
    if (lesson.seoTitle.length > 60) errors.push(`seoTitle too long (${lesson.seoTitle.length}): ${lesson.seoTitle}`);
    if (lesson.description.length < 70 || lesson.description.length > 160) {
      errors.push(`description length invalid (${lesson.description.length}): ${lesson.slug}`);
    }
    if (lesson.intro.split(/[.?!] /).length < 2) errors.push(`intro too short: ${lesson.slug}`);
    if (lesson.notes.length < 3) errors.push(`notes < 3: ${lesson.slug}`);
    for (const line of lesson.code) {
      if (line.length > 48) errors.push(`code line > 48 (${line.length}): ${lesson.slug}: ${line}`);
    }
    for (const step of lesson.steps as Step[]) {
      try {
        frameScene(step.scene);
        const hidden = hiddenTexts(step.scene);
        if (hidden.length > 0) errors.push(`hiddenTexts in ${lesson.slug} (${step.title}): ${hidden.join(", ")}`);
      } catch (err) {
        errors.push(`frameScene error in ${lesson.slug} (${step.title}): ${(err as Error).message}`);
      }
      const words = step.text.split(/\s+/).length;
      if (words >= 60) errors.push(`step words >= 60 (${words}) in ${lesson.slug} (${step.title})`);
      if (step.title.length > 48) errors.push(`step title > 48 (${step.title.length}) in ${lesson.slug}: ${step.title}`);
      const hosts = new Map<string, string>();
      for (const e of step.scene.entities) {
        if (e.kind === "block" && e.host) {
          const from = hosts.get(e.id) ?? e.from;
          if (from && !isJoined(step.scene, from, e.host)) {
            errors.push(`message ${e.id} not joined (${from} -> ${e.host}) in ${lesson.slug} (${step.title})`);
          }
          hosts.set(e.id, e.host);
        }
      }
    }
    for (const q of lesson.questions) {
      const idx = lesson.steps.findIndex((s) => s.title === q.after);
      if (idx < 0 || idx >= lesson.steps.length - 1) {
        errors.push(`Question "${q.ask}" must sit before final step in ${lesson.slug}`);
      }
    }
    for (const rel of lesson.related) {
      if (!existingPaths.has(rel.path)) errors.push(`Unknown related path ${rel.path} in ${lesson.slug}`);
    }
    return { ...builtLesson, position: index + 1 };
  });

  if (errors.length > 0) throw new Error(`${errors.length} validation errors:\n${errors.join("\n")}`);
  return rows;
}

export function buildBackendMigrationSql() {
  const built = buildBackendLessons();
  const summaryValues = built
    .map(
      ({ lesson, preview, isOpen, position }) =>
        `  (${sqlLiteral(lesson.subject)}, ${sqlLiteral(lesson.slug)}, ${sqlLiteral(lesson.title)}, ${sqlLiteral(lesson.seoTitle)}, ${sqlLiteral(lesson.description)}, ${sqlLiteral(lesson.intro)}, ${sqlArray(lesson.keywords)}, ${lesson.steps.length}, ${sqlJsonb(coverScene(lesson))}, ${isOpen}, ${position}, ${sqlJsonb(preview)})`,
    )
    .join(",\n");

  const contentValues = built
    .map(({ lesson }) => `  (${sqlLiteral(lesson.subject)}, ${sqlLiteral(lesson.slug)}, ${sqlJsonb(lesson)})`)
    .join(",\n");

  return `-- Backend-stored lessons catalog & payloads (${built.length} additional lessons stored in Postgres rather than the compute bundle).
create table if not exists public.lesson_summaries (
  subject text not null check (subject in ('algorithms', 'system-design', 'networking', 'electronics', 'security', 'ai', 'aws')),
  slug text not null check (slug ~ '^[a-z0-9-]+$'),
  title text not null,
  seo_title text not null check (char_length(seo_title) <= 60),
  description text not null check (char_length(description) between 70 and 160),
  intro text not null,
  keywords text[] not null default '{}',
  steps_count int not null check (steps_count between 6 and 12),
  cover_scene jsonb not null,
  is_open boolean not null default false,
  position int not null default 0,
  preview jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (subject, slug)
);
create index if not exists lesson_summaries_subject_pos_idx on public.lesson_summaries (subject, position, slug);
alter table public.lesson_summaries enable row level security;
drop policy if exists "public_read" on public.lesson_summaries;
create policy "public_read" on public.lesson_summaries for select to anon, authenticated using (true);
grant select on public.lesson_summaries to anon, authenticated;

create table if not exists public.lesson_contents (
  subject text not null,
  slug text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (subject, slug),
  foreign key (subject, slug) references public.lesson_summaries (subject, slug) on delete cascade
);
create index if not exists lesson_contents_slug_idx on public.lesson_contents (slug);
alter table public.lesson_contents enable row level security;
drop policy if exists "open_read" on public.lesson_contents;
create policy "open_read" on public.lesson_contents for select to anon
  using (exists (
    select 1 from public.lesson_summaries s
    where s.subject = lesson_contents.subject and s.slug = lesson_contents.slug and s.is_open
  ));
drop policy if exists "member_read" on public.lesson_contents;
create policy "member_read" on public.lesson_contents for select to authenticated using (true);
grant select on public.lesson_contents to anon, authenticated;

insert into public.lesson_summaries (
  subject, slug, title, seo_title, description, intro, keywords, steps_count, cover_scene, is_open, position, preview
)
values
${summaryValues}
on conflict (subject, slug) do update set
  title = excluded.title,
  seo_title = excluded.seo_title,
  description = excluded.description,
  intro = excluded.intro,
  keywords = excluded.keywords,
  steps_count = excluded.steps_count,
  cover_scene = excluded.cover_scene,
  is_open = excluded.is_open,
  position = excluded.position,
  preview = excluded.preview,
  updated_at = now();

insert into public.lesson_contents (subject, slug, payload)
values
${contentValues}
on conflict (subject, slug) do update set
  payload = excluded.payload,
  updated_at = now();
`;
}

export const BACKEND_MIGRATION_PATH = resolve(process.cwd(), "migrations/20261229120000_backend_lessons.sql");

export function writeBackendMigration() {
  const sql = buildBackendMigrationSql();
  writeFileSync(BACKEND_MIGRATION_PATH, sql, "utf8");
  return sql;
}
