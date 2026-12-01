import { BusinessContactModel, IBusinessContact } from '@/models/business-contact.model.js'
import { escapeRegex } from '@/validations/common.validation.js'

interface GetContactsInput {
  page: number
  limit: number
  search?: string
}

interface GetContactsOutput {
  data: IBusinessContact[]
  currentPage: number
  totalPages: number
  total: number
}

/** Fields that are safe to expose on the public website. */
export const PUBLIC_CONTACT_FIELDS = 'displayName description phoneNumbers email socialLinks website'

export class BusinessContactRepository {
  async createContact(data: Partial<IBusinessContact>): Promise<IBusinessContact> {
    const contact = new BusinessContactModel(data)
    return await contact.save()
  }

  async getContacts(input: GetContactsInput): Promise<GetContactsOutput> {
    const { page, limit, search } = input
    const skip = (page - 1) * limit

    const query: Record<string, unknown> = {}

    if (search) {
      const pattern = { $regex: escapeRegex(search), $options: 'i' }
      query.$or = [{ displayName: pattern }, { email: pattern }, { 'phoneNumbers.number': pattern }]
    }

    const [data, total] = await Promise.all([
      BusinessContactModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      BusinessContactModel.countDocuments(query),
    ])

    return {
      data,
      currentPage: page,
      totalPages: Math.ceil(total / limit) || 1,
      total,
    }
  }

  async getContactById(id: string): Promise<IBusinessContact | null> {
    return await BusinessContactModel.findById(id)
  }

  /** The contact shown on the public site: the most recently updated active one. */
  async getPublicContact() {
    return await BusinessContactModel.findOne({ isActive: true })
      .sort({ updatedAt: -1 })
      .select(`${PUBLIC_CONTACT_FIELDS} -_id`)
      .lean()
  }

  async updateContact(id: string, data: Partial<IBusinessContact>): Promise<IBusinessContact | null> {
    return await BusinessContactModel.findByIdAndUpdate(id, { $set: data }, { returnDocument: 'after', runValidators: true })
  }

  async deleteContact(id: string): Promise<IBusinessContact | null> {
    return await BusinessContactModel.findByIdAndDelete(id)
  }
}
