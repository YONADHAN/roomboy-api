import { Schema, model, Document } from 'mongoose'

export type UserRole = 'user' | 'admin'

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
  },
  {
    timestamps: true,
  }
)

export const UserModel = model<IUser>('User', UserSchema)
