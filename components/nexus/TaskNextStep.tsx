import Link from "next/link";

export default function TaskNextStep({ status, workspaceId }: { status?: string; workspaceId: string }) {
  const base = `/app/w/${encodeURIComponent(workspaceId)}`;
  let instruction;
  switch (status) {
    case "NEEDS_INFORMATION":
      instruction = "Include the requested details in your next instruction.";
      break;
    case "REQUIRES_CONNECTOR":
      instruction = <>Open <Link href={`${base}/connections`}>Connections</Link> to connect the required account, then retry.</>;
      break;
    case "PREPARED_ACTION":
    case "REVIEW_REQUIRED":
    case "NEEDS_APPROVAL":
      instruction = <>Review the prepared action. Check <Link href={`${base}/approvals`}>Approvals</Link> for pending requests before retrying.</>;
      break;
    case "CAPABILITY_MISMATCH":
      instruction = <>Choose an agent with the required skills in <Link href={`${base}/workforce`}>AI Workforce</Link>.</>;
      break;
    default:
      return null;
  }

  return <p style={{ color: "#f5c477", fontSize: "13px", lineHeight: 1.5 }}>{instruction}</p>;
}
