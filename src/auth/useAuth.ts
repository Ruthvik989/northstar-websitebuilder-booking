import { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../services/supabase';

export type AppRole = 'customer' | 'owner';

export interface AuthState {
  user: User | null;
  role: AppRole | null;
  loading: boolean;
  roleLoading: boolean;
  error: string;
}

export function useAuth(): AuthState {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [roleLoading, setRoleLoading] = useState(isSupabaseConfigured);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) setError(sessionError.message);
      setUser(data.session?.user ?? null);
      setRoleLoading(Boolean(data.session?.user));
      setLoading(false);
    }).catch((issue: unknown) => {
      if (!active) return;
      setError(issue instanceof Error ? issue.message : 'Could not check your sign-in.');
      setLoading(false);
      setRoleLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setUser(session?.user ?? null);
      setRole(null);
      setRoleLoading(Boolean(session?.user));
      setError('');
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!supabase || !user) {
      setRole(null);
      setRoleLoading(false);
      return;
    }

    let active = true;
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
      .then(({ data, error: profileError }) => {
        if (!active) return;
        if (profileError) {
          setError(profileError.message);
          setRole(null);
          setRoleLoading(false);
          return;
        }
        setRole(data?.role === 'owner' ? 'owner' : 'customer');
        setRoleLoading(false);
      }, (issue: unknown) => {
        if (!active) return;
        setError(issue instanceof Error ? issue.message : 'Could not check your account access.');
        setRole(null);
        setRoleLoading(false);
      });

    return () => { active = false; };
  }, [user]);

  return { user, role, loading, roleLoading, error };
}

export async function sendSignInLink(email: string, returnPath: string): Promise<void> {
  if (!supabase) throw new Error('Set the Supabase URL and public anon key to enable sign-in.');
  const redirectTo = new URL(returnPath, window.location.origin).toString();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
  });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
