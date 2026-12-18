import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { UserPlus, Trash2, Mail, Send, AlertTriangle } from 'lucide-react'
import { supabase, errorMessage, type Tables } from '../lib/supabase'
import { useOrg } from '../context/AuthContext'
import { Alert, Badge, Button, Card, Field, Modal, PageHeader, Spinner, confirmAction, useToast } from '../components/ui'
import { ROLE_LABELS, ROLES_BY_ORG, type Role } from '../lib/labels'
import { fmtDate, fmtDateTime, fullName } from '../lib/format'
import { sendInvitation } from '../lib/invitations'

type OrgUser = { user_id: string; role: Role; full_name: string | null; email: string | null; created_at: string }

const ROLE_HELP: Partial<Record<Role, string>> = {
  org_admin: 'Accès complet : paramètres, abonnement, utilisateurs, données.',
  director: 'Gestion des membres, rapports, journal d\'activité.',
  hr_manager: 'Gestion du personnel, congés, présences.',
  teacher: 'Consultation, pointage et clôture des présences.',
  professor: 'Consultation, pointage et clôture des présences.',
  supervisor: 'Pointage, correction des présences, justifications.',
  employee: 'Consulte ses propres présences, demande des congés.',
  student: 'Consulte ses propres présences, dépose des justifications.',
  pupil: 'Consulte ses propres présences, dépose des justifications.',
}

export function UsersPage() {
  const { org, role, userId } = useOrg()
  const toast = useToast()
  const [users, setUsers] = useState<OrgUser[] | null>(null)
  const [invites, setInvites] = useState<Tables<'invitations'>[]>([])
  const [open, setOpen] = useState(false)
  const roles = ROLES_BY_ORG[org.type]
  const isAdmin = role === 'org_admin'

  const load = useCallback(async () => {
    const [u, i] = await Promise.all([
      supabase.rpc('org_users', { p_org: org.id }),
      supabase.from('invitations').select('*').eq('org_id', org.id).is('accepted_at', null).order('created_at', { ascending: false }),
    ])
    if (u.error) toast('error', errorMessage(u.error))
    setUsers((u.data ?? []) as OrgUser[]); setInvites(i.data ?? [])
  }, [org.id, toast])
  useEffect(() => { load() }, [load])

  async function changeRole(u: OrgUser, r: Role) {
    const { error, count } = await supabase.from('memberships').update({ role: r }, { count: 'exact' }).eq('org_id', org.id).eq('user_id', u.user_id)
    if (error || !count) return toast('error', error ? errorMessage(error) : 'Modification non autorisée.')
    toast('success', 'Rôle mis à jour.')
    load()
  }
  async function removeUser(u: OrgUser) {
    if (!confirmAction(`Retirer l'accès de ${u.full_name || u.email} à ${org.name} ?`)) return
    const { error, count } = await supabase.from('memberships').delete({ count: 'exact' }).eq('org_id', org.id).eq('user_id', u.user_id)
    if (error || !count) return toast('error', error ? errorMessage(error) : 'Suppression non autorisée.')
    load()
  }
  const [resending, setResending] = useState<string | null>(null)
  async function resend(id: string) {
    setResending(id)
    const r = await sendInvitation(id)
    setResending(null)
    toast(r.ok ? 'success' : 'error', r.message)
    load()
  }
  async function cancelInvite(id: string) {
    const { error } = await supabase.from('invitations').delete().eq('id', id)
    if (error) return toast('error', errorMessage(error))
    load()
  }

  return (
    <div>
      <PageHeader title="Utilisateurs & rôles" subtitle="Invitez votre équipe : chaque personne reçoit un e-mail, choisit son mot de passe et obtient automatiquement son rôle."
        actions={<Button onClick={() => setOpen(true)}><UserPlus className="h-4 w-4" /> Inviter</Button>} />
      {!users ? <Spinner /> : (
        <Card className="overflow-hidden p-0 sm:p-0">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Utilisateur</th><th className="px-4 py-3">Rôle</th><th className="hidden px-4 py-3 sm:table-cell">Depuis</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.user_id}>
                  <td className="px-4 py-2"><div className="font-medium text-navy-900">{u.full_name || '—'}{u.user_id === userId && <span className="ml-1 text-xs text-slate-400">(vous)</span>}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                  <td className="px-4 py-2">
                    {isAdmin && u.user_id !== userId ? (
                      <select className="input w-auto py-1" value={u.role} onChange={(e) => changeRole(u, e.target.value as Role)} aria-label="Rôle">
                        {[...new Set([...roles, u.role])].map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                    ) : <Badge className="bg-electric-50 text-electric-600">{ROLE_LABELS[u.role]}</Badge>}
                  </td>
                  <td className="hidden px-4 py-2 text-slate-500 sm:table-cell">{fmtDate(u.created_at)}</td>
                  <td className="px-4 py-2 text-right">{isAdmin && u.user_id !== userId && <button onClick={() => removeUser(u)} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" aria-label="Retirer"><Trash2 className="h-4 w-4" /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {invites.length > 0 && (
        <Card className="mt-4">
          <h2 className="mb-2 font-semibold text-navy-900">Invitations en attente</h2>
          <ul className="divide-y divide-slate-100 text-sm">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`invite-${i.email}`}>
                <div className="min-w-0">
                  <span className="flex items-center gap-2"><Mail className="h-4 w-4 text-slate-400" />{i.email} <Badge>{ROLE_LABELS[i.role]}</Badge></span>
                  <div className="mt-0.5 text-xs">
                    {i.send_error
                      ? <span className="inline-flex items-center gap-1 text-rose-600"><AlertTriangle className="h-3.5 w-3.5" /> E-mail non envoyé : {i.send_error}</span>
                      : i.sent_at
                        ? <span className="text-emerald-700">E-mail envoyé le {fmtDateTime(i.sent_at, org.timezone)}{i.send_count > 1 ? ` (${i.send_count} envois)` : ''}</span>
                        : <span className="text-slate-500">Pas d'e-mail envoyé : la personne s'inscrit elle-même avec cette adresse, ou a déjà un compte.</span>}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Button variant="secondary" className="py-1 text-xs" onClick={() => resend(i.id)} loading={resending === i.id}><Send className="h-3.5 w-3.5" /> {i.sent_at || i.send_error ? "Renvoyer l'e-mail" : "Envoyer l'e-mail"}</Button>
                  <button onClick={() => cancelInvite(i.id)} className="text-xs text-rose-600 hover:underline">Annuler</button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="mt-4">
        <h2 className="mb-2 font-semibold text-navy-900">Permissions par rôle</h2>
        <ul className="grid gap-2 text-sm sm:grid-cols-2">{roles.map((r) => <li key={r}><b>{ROLE_LABELS[r]}</b> — <span className="text-slate-600">{ROLE_HELP[r]}</span></li>)}</ul>
      </Card>
      {open && <InviteForm onClose={() => setOpen(false)} onSaved={() => { setOpen(false); load() }} />}
    </div>
  )
}

function InviteForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { org, role, userId } = useOrg()
  const toast = useToast()
  const roles = ROLES_BY_ORG[org.type].filter((r) => r !== 'org_admin' || role === 'org_admin')
  const [f, setF] = useState({ email: '', role: roles[1] ?? roles[0], person_id: '' })
  const [people, setPeople] = useState<Tables<'people'>[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    supabase.from('people').select('*').eq('org_id', org.id).eq('active', true).is('user_id', null).order('last_name').then(({ data }) => setPeople(data ?? []))
  }, [org.id])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const email = f.email.trim().toLowerCase()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setError('Adresse e-mail invalide.')
    setSaving(true)
    const { data, error } = await supabase.from('invitations').insert({ org_id: org.id, email, role: f.role, person_id: f.person_id || null, invited_by: userId }).select('id').single()
    if (error) { setSaving(false); return setError(errorMessage(error)) }
    // Envoi automatique de l'e-mail d'invitation
    const r = await sendInvitation(data.id)
    setSaving(false)
    if (r.ok) toast('success', r.message)
    else toast('error', `Invitation enregistrée, mais l'e-mail n'est pas parti : ${r.message} Vous pouvez le renvoyer, ou communiquer à ${email} l'adresse d'inscription : ${window.location.origin}/signup`)
    onSaved()
  }

  return (
    <Modal open onClose={onClose} title="Inviter un utilisateur">
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="E-mail *"><input type="email" className="input" value={f.email} onChange={(e) => {
          const email = e.target.value
          const match = people.find((p) => p.email?.toLowerCase() === email.trim().toLowerCase())
          setF({ ...f, email, person_id: match?.id ?? f.person_id })
        }} /></Field>
        <Field label="Rôle *" hint={ROLE_HELP[f.role]}>
          <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select>
        </Field>
        <Field label="Lier à une fiche membre" hint="Permet à l'élève / employé de voir ses propres présences et sa carte.">
          <select className="input" value={f.person_id} onChange={(e) => setF({ ...f, person_id: e.target.value })}>
            <option value="">— Aucune —</option>
            {people.map((p) => <option key={p.id} value={p.id}>{fullName(p)}{p.matricule ? ` (${p.matricule})` : ''}</option>)}
          </select>
        </Field>
        <Alert kind="info">Un e-mail d'invitation est envoyé automatiquement : la personne clique sur le lien, choisit son mot de passe et accède directement à {org.name}. Si elle a déjà un compte, l'accès est ajouté à sa prochaine connexion.</Alert>
        <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Annuler</Button><Button type="submit" loading={saving}><Send className="h-4 w-4" /> Inviter et envoyer l'e-mail</Button></div>
      </form>
    </Modal>
  )
}
