import Link from "next/link";

export default function ApprovalsPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Approval Center</h1>
        <p className="text-sm text-muted-foreground">
          Recovery manager approvals run inside the{" "}
          <Link href="/recovery" className="underline">
            Recovery Center
          </Link>{" "}
          workflow after supervisor validation. Booking approvals remain on the Service Desk.
        </p>
      </header>
    </div>
  );
}