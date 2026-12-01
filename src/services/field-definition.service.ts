import { FieldDefinitionRepository } from '@/repositories/field-definition.repository.js'
import {
  CreateFieldDefinitionDTO,
  UpdateFieldDefinitionDTO,
  FieldDefinitionQueryDTO,
  normaliseRules,
} from '@/validations/field-definition.validation.js'
import { IFieldDefinition } from '@/models/field-definition.model.js'
import { ConflictError, NotFoundError } from '@/constants/app-error.js'

const isSelectType = (dataType: string) => dataType === 'select' || dataType === 'multi-select'

export class FieldDefinitionService {
  private repository: FieldDefinitionRepository

  constructor() {
    this.repository = new FieldDefinitionRepository()
  }

  async create(data: CreateFieldDefinitionDTO): Promise<IFieldDefinition> {
    const payload = {
      ...data,
      options: isSelectType(data.dataType) ? data.options : undefined,
      rules: normaliseRules(data.rules),
    }

    const existing = await this.repository.findByEntityTypeAndFieldKey(data.entityType, data.fieldKey)
    if (existing && !existing.isDeleted) {
      throw new ConflictError(
        `A field with key "${data.fieldKey}" already exists for ${data.entityType}`,
        'FIELD_KEY_EXISTS'
      )
    }
    if (existing) {
      // The key belonged to a deleted field: reuse the row instead of failing on the unique index.
      const revived = await this.repository.revive(String(existing._id), payload)
      if (!revived) throw new ConflictError('Field definition was modified concurrently, please retry')
      return revived
    }

    return await this.repository.create(payload)
  }

  async getAll(query: FieldDefinitionQueryDTO) {
    return await this.repository.findAll(query)
  }

  async getById(id: string): Promise<IFieldDefinition> {
    const fieldDefinition = await this.repository.findById(id)
    if (!fieldDefinition) throw new NotFoundError('Field definition')
    return fieldDefinition
  }

  async update(id: string, data: UpdateFieldDefinitionDTO): Promise<IFieldDefinition> {
    const current = await this.getById(id)
    const dataType = data.dataType ?? current.dataType

    const set: Record<string, unknown> = {}
    const unset: string[] = []

    if (data.label !== undefined) set.label = data.label
    if (data.dataType !== undefined) set.dataType = data.dataType
    if (data.required !== undefined) set.required = data.required
    if (data.isActive !== undefined) set.isActive = data.isActive

    if (isSelectType(dataType)) {
      const options = data.options ?? current.options
      if (!options || options.length === 0) {
        throw new ConflictError('Options are required for select and multi-select data types', 'OPTIONS_REQUIRED')
      }
      if (data.options !== undefined) set.options = data.options
    } else if (data.dataType !== undefined) {
      unset.push('options')
    }

    if (data.rules !== undefined) {
      const rules = normaliseRules(data.rules)
      if (rules && Object.keys(rules).length > 0) set.rules = rules
      else unset.push('rules')
    }

    const updated = await this.repository.update(id, set, unset)
    if (!updated) throw new NotFoundError('Field definition')
    return updated
  }

  async toggleStatus(id: string): Promise<IFieldDefinition> {
    const fieldDefinition = await this.repository.toggleStatus(id)
    if (!fieldDefinition) throw new NotFoundError('Field definition')
    return fieldDefinition
  }

  async delete(id: string): Promise<IFieldDefinition> {
    const fieldDefinition = await this.repository.softDelete(id)
    if (!fieldDefinition) throw new NotFoundError('Field definition')
    return fieldDefinition
  }
}
