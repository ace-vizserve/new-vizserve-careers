/**
 * Candidate resumes and face thumbnails live in the `candidate-resume`
 * storage bucket. The bucket is meant to be private: the database stores the
 * object *path* (e.g. `uploads/<uuid>/Resume.pdf`), and the browser opens a
 * file through `/api/applications/<id>/resume` or `/face`, which checks access
 * and redirects to a short-lived signed URL.
 *
 * Rows written before this change hold a full public URL instead of a path,
 * so `toStoragePath` accepts both forms.
 *
 * Kept free of server-only imports so client components can use it too.
 */
export const CANDIDATE_BUCKET = "candidate-resume";

const URL_MARKERS = [
  `/storage/v1/object/public/${CANDIDATE_BUCKET}/`,
  `/storage/v1/object/sign/${CANDIDATE_BUCKET}/`,
  `/storage/v1/object/${CANDIDATE_BUCKET}/`,
];

/** Object path inside the bucket, from a stored path or a legacy URL. */
export function toStoragePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let v = value.trim();
  if (!v) return null;

  if (/^https?:\/\//i.test(v)) {
    const marker = URL_MARKERS.find((m) => v.includes(m));
    if (!marker) return null;
    v = v.slice(v.indexOf(marker) + marker.length).split(/[?#]/)[0];
    try {
      v = decodeURIComponent(v);
    } catch {
      /* keep the raw path */
    }
  }

  v = v.replace(/^\/+/, "");
  if (!v || v.split("/").includes("..")) return null;
  return v;
}

/** Browser-facing URL for an application's resume (access-checked). */
export const resumeHref = (applicationId: number | string) =>
  `/api/applications/${applicationId}/resume`;

/** Browser-facing URL for an application's face thumbnail (access-checked). */
export const faceHref = (applicationId: number | string) =>
  `/api/applications/${applicationId}/face`;
