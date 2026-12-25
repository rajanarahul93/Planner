// Firebase: Google sign-in and Firestore. The only file that imports Firebase, and it is loaded only when
// someone opens sign-in (or is signed in), so Today never waits for it.
// With VITE_EMULATOR set (a test build) it talks to the local emulators under a made-up demo- project,
// never the real one.
import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential, signInWithPopup, signOut as end, type User } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { firebaseConfig } from '../firebase'
import { FirestoreRemote } from './firestore'
import { RemoteError } from './remote'

const EMU = import.meta.env.VITE_EMULATOR as string | undefined // the emulators' host, e.g. 127.0.0.1
const app = initializeApp(EMU ? { apiKey: 'demo-key', authDomain: `${EMU}`, projectId: 'demo-hearthbloom', appId: 'demo' } : firebaseConfig)
const auth = getAuth(app)
const fs = getFirestore(app)
if (EMU) {
  connectAuthEmulator(auth, `http://${EMU}:9099`, { disableWarnings: true })
  connectFirestoreEmulator(fs, EMU, 8085)
}

export interface Who { uid: string; email: string; name: string }
const who = (u: User): Who => ({ uid: u.uid, email: u.email ?? '', name: u.displayName ?? '' })

/** Plain words for a sign-in that didn't work; '' when the person just closed the window. */
export function signInProblem(e: unknown) {
  const code = (e as { code?: string }).code ?? ''
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' || code === 'auth/user-cancelled') return ''
  if (code === 'auth/popup-blocked') return 'Your browser blocked the Google window. Allow pop-ups for this site, then press Sign in with Google again.'
  if (code === 'auth/network-request-failed') return "Couldn't reach Google. Check your connection and try again."
  console.error(e)
  return "Sign-in didn't work. Try again in a moment."
}

/** Must be called straight from the click: browsers only allow a pop-up opened by the click itself. */
export async function signIn(): Promise<Who> {
  const r = await signInWithPopup(auth, new GoogleAuthProvider().setCustomParameters({ prompt: 'select_account' }))
  return who(r.user)
}

/** Test builds only: sign in on the auth emulator as a made-up Google user, with no window. */
export const testSignIn = EMU
  ? async (sub: string, email: string) => who((await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true })))).user)
  : undefined

export async function current(): Promise<Who | null> {
  await auth.authStateReady()
  return auth.currentUser ? who(auth.currentUser) : null
}
export const signOut = () => end(auth)

/** The cloud for this account; refuses (as signed out) if the browser's sign-in is for someone else or gone. */
export async function remoteFor(uid: string) {
  const u = await current()
  if (u?.uid !== uid) throw new RemoteError('unauthenticated', 'not signed in')
  return new FirestoreRemote(fs, uid)
}
