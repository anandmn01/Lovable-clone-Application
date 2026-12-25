export type ProjectRole = 'OWNER' | 'EDITOR' | 'VIEWER';

export type MessageRole = 'USER' | 'ASSISTANT' | 'SYSTEM' | 'TOOL';

export type ChatEventType = 'THOUGHT' | 'MESSAGE' | 'FILE_EDIT' | 'TOOL_LOG';

export interface UserProfile {
  id: number;
  username: string;
  name: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface PlanDto {
  id: number;
  name: string;
  maxProjects: number | null;
  maxTokensPerDay: number | null;
  unlimitedAi: boolean | null;
  price: string | null;
}

export interface SubscriptionResponse {
  plan: PlanDto | null;
  status: string | null;
  currentPeriodEnd: string | null;
  tokensUsedThisCycle: number | null;
}

export interface ProjectSummary {
  id: number;
  name: string;
  createdAt: string;
  updatedAt: string;
  role: ProjectRole;
}

export interface ProjectResponse {
  id: number;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileNode {
  path: string;
}

export interface FileTreeDto {
  files: FileNode[];
}

export interface MemberResponse {
  userId: number;
  username: string;
  name: string;
  projectRole: ProjectRole;
  invitedAt: string;
}

export interface ChatEventResponse {
  id: number;
  type: ChatEventType;
  sequenceOrder: number;
  content: string;
  filePath: string | null;
  metadata: string | null;
}

export interface ChatResponse {
  id: number;
  role: MessageRole;
  events: ChatEventResponse[];
  content: string;
  tokensUsed: number | null;
  createdAt: string;
}

export interface DeployResponse {
  previewUrl: string;
}
