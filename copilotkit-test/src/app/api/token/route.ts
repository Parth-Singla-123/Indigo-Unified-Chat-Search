import { NextRequest, NextResponse } from "next/server";

const API_BASE =
  "https://api-dotrez45-nonprod-az-navitaire.goindigo.in/api/nsk/v2";
const USER_KEY = "b4334fd35ec653d2c4e6a1ea561963bf";

async function fetchSessionToken(
  pnr: string,
  lastName: string,
): Promise<string> {
  // Step 1: create anonymous token
  const tokenRes = await fetch(`${API_BASE}/token`, {
    method: "POST",
    headers: { "content-type": "application/json", user_key: USER_KEY },
    body: JSON.stringify({ applicationName: "IBE" }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Token creation failed (${tokenRes.status})`);
  }
  const tokenJson = await tokenRes.json();
  const token: string = tokenJson?.data?.token;
  if (!token) {
    throw new Error("Token not found in create-token response");
  }

  // Step 2: load booking into session (response body not needed)
  const bookingRes = await fetch(
    `${API_BASE}/booking/retrieve?recordLocator=${encodeURIComponent(
      pnr,
    )}&LastName=${encodeURIComponent(lastName)}`,
    {
      method: "GET",
      headers: { authorization: token, user_key: USER_KEY },
    },
  );
  if (!bookingRes.ok) {
    throw new Error(`Booking retrieve failed (${bookingRes.status})`);
  }

  return token;
}

export async function POST(req: NextRequest) {
  try {
    const { pnr, lastName } = await req.json();

    if (!pnr || typeof pnr !== "string" || !pnr.trim()) {
      return NextResponse.json({ error: "pnr is required" }, { status: 400 });
    }
    if (!lastName || typeof lastName !== "string" || !lastName.trim()) {
      return NextResponse.json(
        { error: "lastName is required" },
        { status: 400 },
      );
    }

    const token = await fetchSessionToken(pnr.trim(), lastName.trim());

    return NextResponse.json({ token });
  } catch (error: unknown) {
    console.error("Token route error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to initialize session",
      },
      { status: 500 },
    );
  }
}
