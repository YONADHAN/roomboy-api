import { IUser, UserModel, UserRole } from '@/models/user.model.js'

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

  async incrementTokenVersion(id: string): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $inc: { tokenVersion: 1 } })
  }

  async updatePasswordAndRevokeSessions(id: string, passwordHash: string): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $set: { password: passwordHash }, $inc: { tokenVersion: 1 } })
  }
}
