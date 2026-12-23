interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  TWW_CONFIG?: {
    supabaseUrl?: string;
    supabaseAnonKey?: string;
  };
  Tesseract?: {
    recognize(
      image: HTMLCanvasElement,
      language: string,
      options: { logger: (message: { status: string; progress: number }) => void },
    ): Promise<{ data: { text: string } }>;
  };
}
