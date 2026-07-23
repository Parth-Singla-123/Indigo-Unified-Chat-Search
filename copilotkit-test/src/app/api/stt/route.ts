import { NextRequest, NextResponse } from "next/server";
import { SarvamAIClient } from "sarvamai";

export async function POST(req: NextRequest) {
  const apiKey = process.env.SARVAM_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "SARVAM_API_KEY is not configured" },
      { status: 500 }
    );
  }

  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio") as File | null;

    if (!audioFile) {
      return NextResponse.json(
        { error: "No audio file provided" },
        { status: 400 }
      );
    }

    const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

    // Convert File to Buffer for the SDK
    const arrayBuffer = await audioFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const response = await client.speechToText.transcribe({
      file: buffer,
      model: "saarika:v2.5",
      language_code: "unknown",
    });

    const transcript = (response as any).transcript || "";

    if (!transcript.trim()) {
      return NextResponse.json(
        { error: "Could not understand audio. Please try again." },
        { status: 422 }
      );
    }

    return NextResponse.json({ transcript });
  } catch (error: unknown) {
    console.error("STT route error:", error);
    return NextResponse.json(
      { error: "Transcription failed" },
      { status: 500 }
    );
  }
}
