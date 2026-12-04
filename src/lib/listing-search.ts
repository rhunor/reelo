import { ObjectId, type Filter } from "mongodb";
import type { Session } from "next-auth";
import { getCollections } from "@/lib/db";
import { isStaffRole } from "@/lib/roles";
import type { Property } from "@/types/models";

// The /listings search — used by the website's listings page and the mobile app's search, so
// both find exactly the same properties and record unmet searches the same way.

export interface ListingSearchParams {
  state?: string;
  city?: string;
  propertyType?: string;
  listingType?: string;
  maxPrice?: string;
}

export interface ListingSearch {
  state?: string;
  city?: string;
  propertyType?: string;
  listingType?: "rent" | "sale";
  maxPrice?: number;
  hasActiveSearch: boolean;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Kept exactly as the page always read its query string (an empty select submits "", which
// is stored as such on a remembered search).
export function parseListingSearch(params: ListingSearchParams): ListingSearch {
  const state = params.state?.trim();
  const city = params.city?.trim();
  const propertyType = params.propertyType?.trim();
  const listingType = params.listingType === "rent" || params.listingType === "sale" ? params.listingType : undefined;
  const maxPrice = params.maxPrice ? Number(params.maxPrice) : undefined;
  return {
    state,
    city,
    propertyType,
    listingType,
    maxPrice,
    hasActiveSearch: Boolean(state || city || propertyType || listingType || maxPrice),
  };
}

// Every published listing matching the search, newest first. A search that finds nothing is
// remembered for signed-in, non-staff accounts: it's both the signal to tell them later when
// something matching is listed, and the record of demand where Reallow has no supply yet.
export async function searchListings(search: ListingSearch, session: Session | null): Promise<Property[]> {
  const { state, city, propertyType, listingType, maxPrice } = search;
  const filter: Filter<Property> = { status: "published" };
  if (state) filter["location.state"] = new RegExp(`^${escapeRegex(state)}$`, "i");
  if (city) filter["location.city"] = new RegExp(`^${escapeRegex(city)}$`, "i");
  if (propertyType) filter.propertyType = new RegExp(`^${escapeRegex(propertyType)}$`, "i");
  if (listingType) filter.listingType = listingType;
  if (maxPrice && !Number.isNaN(maxPrice)) filter.priceNGN = { $lte: maxPrice };

  const { properties, savedSearches } = await getCollections();
  const listings = await properties.find(filter).sort({ createdAt: -1 }).toArray();

  if (search.hasActiveSearch && listings.length === 0 && session?.user && !isStaffRole(session.user.role)) {
    const now = new Date();
    await savedSearches.updateOne(
      {
        userId: new ObjectId(session.user.id),
        "query.state": state,
        "query.city": city,
        "query.propertyType": propertyType,
        "query.listingType": listingType,
        "query.maxPriceNGN": maxPrice,
      },
      {
        $setOnInsert: {
          userId: new ObjectId(session.user.id),
          query: { state, city, propertyType, listingType, maxPriceNGN: maxPrice },
          notifiedListingIds: [],
          createdAt: now,
        },
        $set: { resultCountAtSearch: 0, updatedAt: now },
      },
      { upsert: true },
    );
  }
  return listings;
}
