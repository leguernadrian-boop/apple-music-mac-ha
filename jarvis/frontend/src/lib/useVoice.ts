import { useCallback, useRef, useState } from "react";

// Web Speech API n'a pas de types officiels dans lib.dom pour toutes les cibles.
type SpeechRecognitionLike = any;

/**
 * Reconnaissance vocale native du navigateur (Web Speech API) + synthèse vocale
 * pour les réponses de J.A.R.V.I.S. Fonctionne 100% en local au niveau du HUD ;
 * la compréhension de la commande, elle, est faite par Assist + l'IA locale (Ollama)
 * côté passerelle.
 */
export function useVoice(onResult: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [supported] = useState(() => "webkitSpeechRecognition" in window || "SpeechRecognition" in window);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const start = useCallback(() => {
    if (!supported) return;
    const SpeechRecognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    const recognition: SpeechRecognitionLike = new SpeechRecognition();
    recognition.lang = "fr-FR";
    recognition.continuous = false;
    recognition.interimResults = false;

    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) onResult(transcript);
    };

    recognitionRef.current = recognition;
    recognition.start();
  }, [onResult, supported]);

  const stop = useCallback(() => recognitionRef.current?.stop(), []);

  const speak = useCallback((text: string) => {
    if (!("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "fr-FR";
    utterance.rate = 1.02;
    utterance.pitch = 0.85;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, []);

  return { listening, supported, start, stop, speak };
}
