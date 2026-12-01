import { Schema, model, Document } from 'mongoose'

export type UserRole = 'user' | 'admin'

/**
 * One signed-in browser. `jti` identifies the only refresh token that may be used
 * next; each refresh replaces it. The previous id stays usable for a few seconds
 * so that parallel refreshes (several tabs) do not log the user out.
 */
export interface IAuthSession {
  sid: string
  jti: string
  prevJti?: string
  prevValidUntil?: Date
  expiresAt: Date
}

const AuthSessionSchema = new Schema<IAuthSession>(
  {
    sid: { type: String, required: true },
    jti: { type: String, required: true },
    prevJti: { type: String },
    prevValidUntil: { type: Date },
    expiresAt: { type: Date, required: true },
  },
  { _id: false }
)

export interface IUser extends Document {
  name: string
  email: string
  password: string
  role: UserRole
  /**
   * Incremented on logout and password change. Tokens embed the version they
   * were issued with, so bumping it revokes every outstanding access/refresh token.
   */
  tokenVersion: number
  sessions: IAuthSession[]
  createdAt: Date
  updatedAt: Date
}

const UserSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    sessions: {
      type: [AuthSessionSchema],
      default: [],
      select: false,
    },
  },
  {
    timestamps: true,
  }
)

export const UserModel = model<IUser>('User', UserSchema)
