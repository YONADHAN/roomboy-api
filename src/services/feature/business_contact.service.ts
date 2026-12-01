import { BusinessContactRepository } from '@/repositories/business_contact.repository.js'
import {
  CreateBusinessContactDTO,
  UpdateBusinessContactDTO,
  BusinessContactQueryDTO,
} from '@/validations/business_contact.validation.js'
import { IBusinessContact } from '@/models/business-contact.model.js'
import { NotFoundError } from '@/constants/app-error.js'

const contactRepo = new BusinessContactRepository()

export class BusinessContactService {
  async create(data: CreateBusinessContactDTO): Promise<IBusinessContact> {
    return await contactRepo.createContact(data)
  }

  async getAll(query: BusinessContactQueryDTO) {
    return await contactRepo.getContacts(query)
  }

  async getById(id: string): Promise<IBusinessContact> {
    const contact = await contactRepo.getContactById(id)
    if (!contact) throw new NotFoundError('Business contact')
    return contact
  }

  async getPublicContact() {
    const contact = await contactRepo.getPublicContact()
    if (!contact) throw new NotFoundError('Contact information')
    return contact
  }

  async update(id: string, data: UpdateBusinessContactDTO): Promise<IBusinessContact> {
    const contact = await contactRepo.updateContact(id, data)
    if (!contact) throw new NotFoundError('Business contact')
    return contact
  }

  async toggleStatus(id: string): Promise<IBusinessContact> {
    const contact = await this.getById(id)
    const updated = await contactRepo.updateContact(id, { isActive: !contact.isActive })
    if (!updated) throw new NotFoundError('Business contact')
    return updated
  }

  async delete(id: string): Promise<void> {
    const deleted = await contactRepo.deleteContact(id)
    if (!deleted) throw new NotFoundError('Business contact')
  }
}
