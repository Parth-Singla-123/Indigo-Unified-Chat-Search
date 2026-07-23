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
    const { text } = await req.json();

    if (!text || typeof text !== "string" || !text.trim()) {
      return NextResponse.json(
        { error: "No text provided" },
        { status: 400 }
      );
    }

    const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

    console.log("TTS route received text:", text);

    const response = await client.textToSpeech.convert({
      text: text.trim(),
      target_language_code: "en-IN",
      model: "bulbul:v3",
      speaker: "ritu",
    });

    const audioBase64 = response.audios?.[0];

    if (!audioBase64) {
      return NextResponse.json(
        { error: "No audio generated" },
        { status: 500 }
      );
    }

    return NextResponse.json({ audio: audioBase64 });
  } catch (error: unknown) {
    console.error("TTS route error:", error);
    return NextResponse.json(
      { error: "Text-to-speech conversion failed" },
      { status: 500 }
    );
  }
}
