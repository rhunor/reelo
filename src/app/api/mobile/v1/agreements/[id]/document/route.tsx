import { getCollections } from "@/lib/db";
import { ObjectId } from "mongodb";
import { loadAgreementForViewer } from "@/lib/agreement-view";
import { verifyDocumentLink } from "@/lib/mobile-tokens";
import { renderStatic } from "@/lib/static-markup";
import { TenancyAgreementDocument } from "@/components/tenancy-agreement-document";
import { SaleAgreementDocument } from "@/components/sale-agreement-document";

// The full agreement document — the very same component the website's /agreements/[id]
// renders — as a plain page the app opens in the phone's in-app browser (where it can also
// be printed or saved as PDF). Opened with the short-lived link from GET /agreements/:id.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const link = await verifyDocumentLink(new URL(request.url).searchParams.get("key") ?? "");
  if (!link || link.agreementId !== id) return page("This link has expired. Go back to the app and open the agreement again.", 401);

  // The person and their access are checked again now, not just when the link was made.
  const { users } = await getCollections();
  const user = ObjectId.isValid(link.userId) ? await users.findOne({ _id: new ObjectId(link.userId) }, { projection: { role: 1, status: 1 } }) : null;
  if (!user || user.status === "banned" || user.status === "deleted") return page("This link has expired.", 401);
  const view = await loadAgreementForViewer(id, { id: link.userId, role: user.role });
  if (!view) return page("Agreement not found.", 404);

  const body = view.isSale ? (
    <SaleAgreementDocument
      agreement={view.agreement}
      sellerName={view.documentLandlordName}
      buyerName={view.documentTenantName}
      propertyAddress={view.documentAddress}
      propertyDescription={view.agreement.terms.propertyDescription}
      completionStatus={view.listing?.completionStatus}
    />
  ) : (
    <TenancyAgreementDocument
      agreement={view.agreement}
      landlordName={view.documentLandlordName}
      tenantName={view.documentTenantName}
      propertyAddress={view.documentAddress}
      propertyDescription={view.agreement.terms.propertyDescription}
      houseRules={view.documentHouseRules}
    />
  );
  return page(renderStatic(body), 200, true);
}

const STYLE = `
  :root { color-scheme: light dark; --ink: #1C1712; --paper: #FBF7F0; --clay: #C1502E; }
  @media (prefers-color-scheme: dark) { :root { --ink: #F5EFE6; --paper: #262119; --clay: #E8774A; } }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.6 -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 18px 48px; }
  article { word-wrap: break-word; }
  header { text-align: center; }
  h2 { font-size: 1.5rem; margin: .4rem 0; }
  h3 { font-size: 1rem; margin: 1.6rem 0 .4rem; }
  p, li { margin: .45rem 0; }
  ul, ol { padding-left: 1.3rem; }
  header p:first-child { color: var(--clay); letter-spacing: .15em; text-transform: uppercase; font-size: .75rem; }
  .italic { font-style: italic; }
  @media print { body { background: #fff; color: #000; } }
`;

function page(content: string, status: number, isHtml = false) {
  const escaped = isHtml ? content : `<p>${content.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!)}</p>`;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Reallow agreement</title><style>${STYLE}</style></head><body><main>${escaped}</main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } },
  );
}
