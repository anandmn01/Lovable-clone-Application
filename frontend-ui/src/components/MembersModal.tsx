import React, { useEffect, useState } from 'react';
import { Loader2, Trash2, UserPlus, Users, X } from 'lucide-react';
import { membersApi } from '../lib/api';
import type { MemberResponse, ProjectRole } from '../types/api';

interface MembersModalProps {
  token: string;
  projectId: number;
  currentUserRole: ProjectRole;
  onClose: () => void;
}

const ROLES: ProjectRole[] = ['OWNER', 'EDITOR', 'VIEWER'];

export const MembersModal: React.FC<MembersModalProps> = ({
  token,
  projectId,
  currentUserRole,
  onClose,
}) => {
  const [members, setMembers] = useState<MemberResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('EDITOR');
  const [submitting, setSubmitting] = useState(false);

  const canManage = currentUserRole === 'OWNER';

  const loadMembers = async () => {
    setLoading(true);
    setError(null);
    try {
      setMembers(await membersApi.list(token, projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMembers();
  }, [projectId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const added = await membersApi.invite(token, projectId, inviteEmail.trim(), inviteRole);
      setMembers((prev) => [...prev, added]);
      setInviteEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite member');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (memberId: number, role: ProjectRole) => {
    setError(null);
    try {
      const updated = await membersApi.updateRole(token, projectId, memberId, role);
      setMembers((prev) => prev.map((m) => (m.userId === memberId ? updated : m)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role');
    }
  };

  const handleRemove = async (memberId: number) => {
    setError(null);
    try {
      await membersApi.remove(token, projectId, memberId);
      setMembers((prev) => prev.filter((m) => m.userId !== memberId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-400" />
            Project Collaborators
          </h3>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-white rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        {canManage && (
          <form onSubmit={handleInvite} className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="teammate@example.com"
              className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as ProjectRole)}
              className="bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-xs text-zinc-200 focus:outline-none"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={submitting}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>Invite</span>
            </button>
          </form>
        )}

        {error && (
          <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-8 flex items-center justify-center text-zinc-500 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading members...</span>
          </div>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {members.map((member) => (
              <div
                key={member.userId}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800/80"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium text-zinc-100 truncate">{member.name || member.username}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{member.username}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canManage ? (
                    <>
                      <select
                        value={member.projectRole}
                        onChange={(e) => void handleRoleChange(member.userId, e.target.value as ProjectRole)}
                        className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleRemove(member.userId)}
                        className="p-1.5 text-zinc-500 hover:text-red-400 hover:bg-zinc-900 rounded-lg cursor-pointer"
                        title="Remove member"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                      {member.projectRole}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
