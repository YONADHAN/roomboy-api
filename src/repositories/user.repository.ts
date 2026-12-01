import { IAuthSession, IUser, UserModel, UserRole } from '@/models/user.model.js'

/** Signed-in browsers kept per user; the oldest is dropped beyond this. */
export const MAX_SESSIONS = 10

export interface RefreshState {
  id: string
  role: UserRole
  tokenVersion: number
  session: IAuthSession | null
}

export interface AuthUserSnapshot {
  id: string
  role: UserRole
  tokenVersion: number
}

export class UserRepository {
  async createUser(data: Partial<IUser>): Promise<IUser> {
    const user = new UserModel(data)
    return await user.save()
  }

  /** Includes the password hash; only use for credential checks. */
  async findByEmailWithPassword(email: string): Promise<IUser | null> {
    return await UserModel.findOne({ email: email.toLowerCase().trim() }).select('+password')
  }

  async findByIdWithPassword(id: string): Promise<IUser | null> {
    return await UserModel.findById(id).select('+password')
  }

  async findById(id: string): Promise<IUser | null> {
    return await UserModel.findById(id)
  }

  async findAuthSnapshot(id: string): Promise<AuthUserSnapshot | null> {
    const user = await UserModel.findById(id).select('role tokenVersion').lean()
    if (!user) return null
    return { id: String(user._id), role: user.role, tokenVersion: user.tokenVersion ?? 0 }
  }

  async adminExists(): Promise<boolean> {
    return (await UserModel.exists({ role: 'admin' })) !== null
  }

  /** Revokes every access and refresh token of the user. */
  async incrementTokenVersion(id: string): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $inc: { tokenVersion: 1 }, $set: { sessions: [] } })
  }

  async updatePasswordAndRevokeSessions(id: string, passwordHash: string): Promise<void> {
    await UserModel.updateOne(
      { _id: id },
      { $set: { password: passwordHash, sessions: [] }, $inc: { tokenVersion: 1 } }
    )
  }

  /** Records a new sign-in, dropping expired sessions and keeping at most `max` of them. */
  async startSession(id: string, session: IAuthSession, max = MAX_SESSIONS): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $pull: { sessions: { expiresAt: { $lte: new Date() } } } })
    await UserModel.updateOne({ _id: id }, { $push: { sessions: { $each: [session], $slice: -max } } })
  }

  async findRefreshState(id: string, sid: string): Promise<RefreshState | null> {
    const user = await UserModel.findById(id).select('role tokenVersion +sessions').lean()
    if (!user) return null
    return {
      id: String(user._id),
      role: user.role,
      tokenVersion: user.tokenVersion ?? 0,
      session: (user.sessions ?? []).find((s) => s.sid === sid) ?? null,
    }
  }

  /**
   * Atomically replaces the session's current refresh token id. Matches only while
   * `jti` is still current, so of two concurrent refreshes exactly one rotates.
   */
  async rotateSession(
    id: string,
    tokenVersion: number,
    rotation: { sid: string; jti: string; nextJti: string; prevValidUntil: Date; expiresAt: Date }
  ): Promise<boolean> {
    const result = await UserModel.updateOne(
      {
        _id: id,
        tokenVersion,
        sessions: { $elemMatch: { sid: rotation.sid, jti: rotation.jti, expiresAt: { $gt: new Date() } } },
      },
      {
        $set: {
          'sessions.$.jti': rotation.nextJti,
          'sessions.$.prevJti': rotation.jti,
          'sessions.$.prevValidUntil': rotation.prevValidUntil,
          'sessions.$.expiresAt': rotation.expiresAt,
        },
      }
    )
    return result.modifiedCount === 1
  }

  async removeSession(id: string, sid: string): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $pull: { sessions: { sid } } })
  }
}
