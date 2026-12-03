/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  readonly VITE_RAZORPAY_KEY_ID?: string
  readonly VITE_API_URL?: string
  readonly VITE_ENQUIRY_EMAIL?: string
  readonly VITE_WHATSAPP_NUMBER?: string
  readonly VITE_GSTIN?: string
  readonly VITE_SELLER_ADDRESS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
