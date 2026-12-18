// Envoi des invitations par e-mail via l'Edge Function « send-invitation ».
import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from './supabase'

export type InviteSendResult = { ok: boolean; status: 'sent' | 'existing_user' | 'accepted' | 'error'; message: string }

export async function sendInvitation(invitationId: string): Promise<InviteSendResult> {
  const { data, error } = await supabase.functions.invoke('send-invitation', {
    body: { invitation_id: invitationId, app_url: window.location.origin },
  })
  if (!error) return { ok: true, status: data.status, message: data.message }
  let message = "Le service d'envoi d'e-mails est injoignable."
  if (error instanceof FunctionsHttpError) {
    try { message = (await error.context.json()).error ?? message } catch { /* réponse illisible */ }
  }
  return { ok: false, status: 'error', message }
}
