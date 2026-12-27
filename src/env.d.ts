/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly TURSO_DATABASE_URL?: string;
  readonly TURSO_AUTH_TOKEN?: string;
  readonly PUBLIC_KANG_ILYAS_WHATSAPP?: string;
  readonly ADMIN_PASSWORD?: string;
  readonly GMAIL_CLIENT_ID?: string;
  readonly GMAIL_CLIENT_SECRET?: string;
  readonly GMAIL_USER?: string;
  readonly GMAIL_APP_PASSWORD?: string;
  readonly GMAIL_REFRESH_TOKEN?: string;
  readonly GMAIL_REDIRECT_URI?: string;
  readonly GMAIL_SENDER_NAME?: string;
  readonly EMAIL_TO?: string;
  readonly EMAIL_SEND_TIME?: string;
  readonly EMAIL_SCHEDULE_ENABLED?: string;
  readonly EMAIL_ADMIN_SECRET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
