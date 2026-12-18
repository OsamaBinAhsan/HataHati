import { GOOGLE_WEB_CLIENT_ID } from './config';
import { ApiError } from './api';

// Loaded only when the button is used, so a problem inside the library cannot stop the app from opening.
const lib = () => require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');

let configured = false;

/** Opens Google's account picker and returns an ID token for our server to check. Returns null if the person backs out. */
export async function googleIdToken(): Promise<string | null> {
  const { GoogleSignin, isSuccessResponse, isErrorWithCode, statusCodes } = lib();
  if (!configured) {
    GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, scopes: ['email', 'profile'] });
    configured = true;
  }
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const r = await GoogleSignin.signIn();
    if (!isSuccessResponse(r)) return null;
    const token = r.data.idToken;
    if (!token) throw new ApiError(0, 'ERR_GOOGLE_NO_TOKEN', 'Google did not return a sign-in token');
    return token;
  } catch (e) {
    if (isErrorWithCode(e) && (e.code === statusCodes.SIGN_IN_CANCELLED || e.code === statusCodes.IN_PROGRESS)) return null;
    if (e instanceof ApiError) throw e;
    // Typical cause during setup: DEVELOPER_ERROR means the Android client id or fingerprint is not registered.
    throw new ApiError(0, 'ERR_GOOGLE_SETUP', e instanceof Error ? e.message : String(e));
  }
}
