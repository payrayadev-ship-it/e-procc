import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Session, User } from '@supabase/supabase-js';
import {
  ContractorAdmin,
  ContractorCategory,
  ContractorCompany,
  ContractorScope,
  MemberRole,
} from '../types/contractor';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  loading: boolean;
  configured: boolean;
  adminProfile: ContractorAdmin | null;
  company: ContractorCompany | null;
  memberRole: MemberRole | null;
  companyScopeIds: string[];
  categories: ContractorCategory[];
  scopes: ContractorScope[];
  unreadNotifications: number;
  refreshProfile: () => Promise<void>;
  refreshNotificationsCount: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [adminProfile, setAdminProfile] = useState<ContractorAdmin | null>(null);
  const [company, setCompany] = useState<ContractorCompany | null>(null);
  const [memberRole, setMemberRole] = useState<MemberRole | null>(null);
  const [companyScopeIds, setCompanyScopeIds] = useState<string[]>([]);
  const [categories, setCategories] = useState<ContractorCategory[]>([]);
  const [scopes, setScopes] = useState<ContractorScope[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const loadReferenceData = useCallback(async () => {
    if (!supabase) return;
    const [catRes, scopeRes] = await Promise.all([
      supabase.from('contractor_categories').select('*').eq('is_active', true).order('sort_order'),
      supabase.from('contractor_scopes').select('*').eq('is_active', true).order('sort_order'),
    ]);
    if (!catRes.error && catRes.data) setCategories(catRes.data as ContractorCategory[]);
    if (!scopeRes.error && scopeRes.data) setScopes(scopeRes.data as ContractorScope[]);
  }, []);

  const refreshNotificationsCount = useCallback(async () => {
    if (!supabase || !user?.id) {
      setUnreadNotifications(0);
      return;
    }
    const { count, error } = await supabase
      .from('contractor_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', user.id)
      .eq('is_read', false);
    if (!error && typeof count === 'number') {
      setUnreadNotifications(count);
    }
  }, [user?.id]);

  const loadUserProfile = useCallback(async (activeUser: User | null) => {
    if (!supabase || !activeUser) {
      setAdminProfile(null);
      setCompany(null);
      setMemberRole(null);
      setCompanyScopeIds([]);
      setUnreadNotifications(0);
      return;
    }

    // 1. Check if internal FGI Admin
    const { data: adminData } = await supabase
      .from('contractor_admins')
      .select('*')
      .eq('user_id', activeUser.id)
      .eq('is_active', true)
      .maybeSingle();

    setAdminProfile((adminData as ContractorAdmin) ?? null);

    // 2. Check contractor company membership
    const { data: membership } = await supabase
      .from('contractor_company_members')
      .select('company_id, member_role')
      .eq('user_id', activeUser.id)
      .eq('is_active', true)
      .limit(1)
      .maybeSingle();

    if (membership?.company_id) {
      setMemberRole(membership.member_role as MemberRole);
      const [compRes, scopeRes] = await Promise.all([
        supabase
          .from('contractor_companies')
          .select('*')
          .eq('id', membership.company_id)
          .single(),
        supabase
          .from('contractor_company_scopes')
          .select('scope_id')
          .eq('company_id', membership.company_id),
      ]);
      setCompany((compRes.data as ContractorCompany) ?? null);
      setCompanyScopeIds((scopeRes.data ?? []).map((r) => r.scope_id as string));
    } else {
      setCompany(null);
      setMemberRole(null);
      setCompanyScopeIds([]);
    }

    // 3. Unread notifications count
    const { count } = await supabase
      .from('contractor_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', activeUser.id)
      .eq('is_read', false);
    setUnreadNotifications(count ?? 0);
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadReferenceData();
    await loadUserProfile(user);
  }, [loadReferenceData, loadUserProfile, user]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    const init = async () => {
      await loadReferenceData();
      const { data } = await supabase!.auth.getSession();
      if (!mounted) return;
      setSession(data.session);
      setUser(data.session?.user ?? null);
      await loadUserProfile(data.session?.user ?? null);
      if (mounted) setLoading(false);
    };

    init();

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, newSession) => {
      if (!mounted) return;
      setSession(newSession);
      setUser(newSession?.user ?? null);
      await loadUserProfile(newSession?.user ?? null);
      if (mounted) setLoading(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadReferenceData, loadUserProfile]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setUser(null);
    setAdminProfile(null);
    setCompany(null);
    setMemberRole(null);
    setCompanyScopeIds([]);
    setUnreadNotifications(0);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user,
        loading,
        configured: isSupabaseConfigured,
        adminProfile,
        company,
        memberRole,
        companyScopeIds,
        categories,
        scopes,
        unreadNotifications,
        refreshProfile,
        refreshNotificationsCount,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
