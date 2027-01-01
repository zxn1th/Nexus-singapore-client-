type CoverLetterInput = {
  applicant: string;
  reference: string;
  documents: { item: string }[];
  ksk?: unknown;
  supportingNote?: string;
};

export function coverLetter(input: CoverLetterInput) {
  return [
    ...(input.ksk ? ["SYNTHETIC KSK DEMO · For consultant rehearsal only"] : []),
    "DRAFT · Confirm with the consultant before use", "",
    "Re: " + input.applicant + " · " + input.reference,
    "Singapore permanent residence application", "",
    "Dear Reviewing Officer,", "",
    "Please find the supporting documents for " + input.applicant + " listed below.",
    "The documents relate to an individual Employment Pass holder’s application for permanent residence.", "",
    ...input.documents.map((doc, index) => (index + 1) + ". " + doc.item),
    ...(input.supportingNote ? ["", input.supportingNote] : []),
    "", "Please contact [consultant contact] if you need any further information.",
    "", "Yours faithfully,", "[Consultant name and firm]",
  ].join("\n");
}
