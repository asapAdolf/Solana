"use client";

import { useState } from "react";
import { useConversation } from "@elevenlabs/react";
import { ELEVENLABS_AGENT_ID } from "@/lib/config";

export interface DatosPacto {
  beneficiario?: string;
  monto?: number | string;
  url?: string;
  condicion?: string;
  horas?: number | string;
}

interface Props {
  herramientas: {
    llenar: (d: DatosPacto) => void;
    firmar: () => Promise<string>;
  };
}

/**
 * Asistente de voz (ElevenLabs Agents). El agente conversa, llena el formulario con la
 * herramienta `llenar_pacto` y, cuando el usuario confirma, abre la wallet con `firmar_pacto`.
 * Nunca mueve dinero solo: la firma siempre la da el usuario en su wallet.
 */
export default function AsistenteVoz({ herramientas }: Props) {
  const [ultimo, setUltimo] = useState("");
  const conv = useConversation({
    onMessage: (m: any) => setUltimo(String(m?.message ?? "")),
    onError: (e: any) => setUltimo(`Error: ${String(e?.message ?? e)}`),
  });

  if (!ELEVENLABS_AGENT_ID) {
    return (
      <div className="rounded-2xl border border-dashed border-stone-300 p-4 text-sm text-stone-500">
        Configura <code>NEXT_PUBLIC_ELEVENLABS_AGENT_ID</code> para crear pactos hablando.
      </div>
    );
  }

  const conectado = conv.status === "connected";

  const iniciar = async () => {
    await navigator.mediaDevices.getUserMedia({ audio: true });
    conv.startSession({
      agentId: ELEVENLABS_AGENT_ID,
      connectionType: "webrtc",
      clientTools: {
        llenar_pacto: async (p: DatosPacto) => {
          herramientas.llenar(p);
          return "Formulario actualizado. Repite al usuario el pacto completo y pregúntale si lo crea.";
        },
        firmar_pacto: async () => {
          try {
            const pacto = await herramientas.firmar();
            return `Pacto creado on-chain con dirección ${pacto}. Dile que el agente ya está vigilando la página.`;
          } catch (e: any) {
            return `No se pudo crear: ${String(e?.message ?? e)}`;
          }
        },
      },
    });
  };

  return (
    <div className="sticky top-6 space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <p className="font-semibold">🎙️ Créalo hablando</p>
      <p className="text-sm text-stone-500">
        Ej.: &ldquo;Págale 20 dólares a Ana cuando se mergee su pull request, tiene hasta el domingo.&rdquo;
      </p>
      <button
        onClick={conectado ? () => conv.endSession() : iniciar}
        className={`w-full rounded-full py-3 font-semibold text-white ${
          conectado ? "bg-red-600 hover:bg-red-500" : "bg-stone-900 hover:bg-stone-700"
        } ${conv.isSpeaking ? "pulso-verde" : ""}`}
      >
        {conectado ? (conv.isSpeaking ? "Hablando… (colgar)" : "Te escucho… (colgar)") : "Hablar con Pacto"}
      </button>
      {ultimo && <p className="rounded-xl bg-stone-100 p-3 text-sm">{ultimo}</p>}
    </div>
  );
}
