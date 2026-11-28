import { config } from "./config.js";

/** Texto a voz con ElevenLabs. Devuelve el MP3. */
export async function hablar(texto: string): Promise<Buffer> {
  if (!config.elevenKey || !config.elevenVoice) {
    throw new Error("Faltan ELEVENLABS_API_KEY o ELEVENLABS_VOICE_ID");
  }
  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${config.elevenVoice}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: { "xi-api-key": config.elevenKey, "content-type": "application/json" },
      body: JSON.stringify({ text: texto, model_id: config.elevenModel }),
    }
  );
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${await res.text()}`);
  return Buffer.from(await res.arrayBuffer());
}
