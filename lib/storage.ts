import { createClient } from "./supabase";

type PdfBucket = "homework-pdfs" | "exam-pdfs";

/**
 * Uploads a PDF to Supabase Storage under a unique timestamped filename
 * and returns its public URL.
 */
export async function uploadClassPdf(
  file: File,
  bucket: PdfBucket,
): Promise<string> {
  const supabase = createClient();

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${Date.now()}-${crypto.randomUUID()}-${safeName}`;

  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: "application/pdf",
    upsert: false,
  });

  if (error) {
    throw new Error(`Failed to upload PDF to ${bucket}: ${error.message}`);
  }

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}
