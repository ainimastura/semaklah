/**
 * Display label for a form name, inferring "Tingkatan N" from the class
 * name's leading digit when the form name is empty or a placeholder like
 * "Unknown Form", so placeholder text never leaks into the UI.
 *
 * Examples:
 *   ("Unknown Form", "1 Bestari")  -> "Tingkatan 1"
 *   (""            , "5 Amanah")   -> "Tingkatan 5"
 *   ("Form 2"      , "2 Amanah")   -> "Form 2"   (real name kept)
 */
export function displayFormName(
  formName: string | null | undefined,
  className: string | null | undefined,
): string {
  const trimmed = (formName ?? "").trim();
  if (trimmed && trimmed !== "Unknown Form") return trimmed;

  const match = /^([1-6])\b/.exec((className ?? "").trim());
  if (match) return `Tingkatan ${match[1]}`;

  return trimmed || "Tingkatan";
}
