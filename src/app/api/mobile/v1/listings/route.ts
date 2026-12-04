import { NextResponse } from "next/server";
import { getApiSession } from "@/lib/api-session";
import { parseListingSearch, searchListings } from "@/lib/listing-search";
import { listingCardDto } from "@/lib/mobile-dto";

// Browse: the same search as the website's /listings page (state, city, propertyType,
// listingType, maxPrice). Signed-in or not, like the website.
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const search = parseListingSearch({
    state: query.get("state") ?? undefined,
    city: query.get("city") ?? undefined,
    propertyType: query.get("propertyType") ?? undefined,
    listingType: query.get("listingType") ?? undefined,
    maxPrice: query.get("maxPrice") ?? undefined,
  });
  const session = await getApiSession();
  const listings = await searchListings(search, session);
  return NextResponse.json(
    { listings: listings.map(listingCardDto), hasActiveSearch: search.hasActiveSearch },
    { headers: { "Cache-Control": "no-store" } },
  );
}

// List a property (the website's new-listing form posts here too).
export { POST } from "@/app/api/listings/route";
