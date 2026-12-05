import './navigation.js';
import { clearPendingWishlist } from './wishlist.js';
import { supabase } from '../lib/supabase.js';

const guest = document.querySelector('#account-guest');
const registration = document.querySelector('#account-registration');
const profile = document.querySelector('#account-profile');
const status = document.querySelector('#account-status');
const signupForm = document.querySelector('#signup-form');
const loginForm = document.querySelector('#login-form');
const profileForm = document.querySelector('#profile-form');

function displayUser(user) {
  guest.hidden = Boolean(user);
  registration.hidden = true;
  profile.hidden = !user;
  if (!user) {
    profileForm.reset();
    document.querySelector('#account-greeting').textContent = '';
    return;
  }
  const name = user.user_metadata?.full_name || user.email || '';
  document.querySelector('#account-greeting').textContent = `Good to see you, ${name}.`;
  profileForm.elements.name.value = name;
  profileForm.elements.email.value = user.email || '';
}

if (new URLSearchParams(location.search).get('reason') === 'wishlist') {
  document.querySelector('#account-guest-note').textContent = 'Create your SheaBliss account to save the rituals you love.';
}

signupForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = signupForm.querySelector('[type="submit"]');
  button.disabled = true;
  const data = new FormData(signupForm);
  try {
    const { data: result, error } = await supabase.auth.signUp({
      email: String(data.get('email')).trim(),
      password: String(data.get('password')),
      options: { data: { full_name: String(data.get('name')).trim() } },
    });
    if (error) throw error;
    if (result.session) displayUser(result.session.user);
    status.textContent = result.session
      ? 'Your account is ready.'
      : 'Check your email to confirm your account before signing in.';
  } catch (error) {
    status.textContent = error.message || 'Account creation failed.';
  } finally {
    button.disabled = false;
  }
});

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = loginForm.querySelector('[type="submit"]');
  button.disabled = true;
  const data = new FormData(loginForm);
  try {
    const { data: result, error } = await supabase.auth.signInWithPassword({
      email: String(data.get('email')).trim(),
      password: String(data.get('password')),
    });
    if (error) throw error;
    displayUser(result.session?.user || null);
    status.textContent = 'You are signed in.';
  } catch (error) {
    status.textContent = error.message || 'Sign-in failed.';
  } finally {
    button.disabled = false;
  }
});

profileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = profileForm.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    const { error } = await supabase.auth.updateUser({
      data: { full_name: String(new FormData(profileForm).get('name')).trim() },
    });
    if (error) throw error;
    const { data, error: sessionError } = await supabase.auth.getUser();
    if (sessionError) throw sessionError;
    displayUser(data.user);
    status.textContent = 'Your details have been saved.';
  } catch (error) {
    status.textContent = error.message || 'Your details could not be saved.';
  } finally {
    button.disabled = false;
  }
});

document.querySelectorAll('[data-sign-out]').forEach((button) => {
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      clearPendingWishlist();
      displayUser(null);
      status.textContent = 'You are signed out.';
    } catch (error) {
      status.textContent = error.message || 'Sign-out failed.';
    } finally {
      button.disabled = false;
    }
  });
});

supabase.auth.onAuthStateChange((_event, session) => {
  status.textContent = '';
  displayUser(session?.user || null);
});

supabase.auth.getSession().then(({ data, error }) => {
  if (error) throw error;
  status.textContent = '';
  displayUser(data.session?.user || null);
}).catch((error) => {
  guest.hidden = false;
  registration.hidden = true;
  profile.hidden = true;
  status.textContent = error.message || 'Account service is unavailable.';
});
