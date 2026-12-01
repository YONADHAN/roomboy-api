import { FieldDefinitionModel, IFieldDefinition, EntityType } from '@/models/field-definition.model.js'
import { FieldDefinitionQueryDTO } from '@/validations/field-definition.validation.js'

type FieldDefinitionWrite = Partial<
  Pick<IFieldDefinition, 'entityType' | 'fieldKey' | 'label' | 'dataType' | 'required' | 'options' | 'rules' | 'isActive'>
>

const NOT_DELETED = { isDeleted: { $ne: true } }

export class FieldDefinitionRepository {
  async create(data: FieldDefinitionWrite): Promise<IFieldDefinition> {
    const fieldDefinition = new FieldDefinitionModel(data)
    return await fieldDefinition.save()
  }

  async findById(id: string): Promise<IFieldDefinition | null> {
    return await FieldDefinitionModel.findOne({ _id: id, ...NOT_DELETED })
  }

  async findAll(query: FieldDefinitionQueryDTO) {
    const { entityType, isActive, page, limit } = query

    const filter: Record<string, unknown> = { ...NOT_DELETED }
    if (entityType) filter.entityType = entityType
    if (isActive !== undefined) filter.isActive = isActive

    const skip = (page - 1) * limit

    const [data, total] = await Promise.all([
      FieldDefinitionModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      FieldDefinitionModel.countDocuments(filter),
    ])

    return {
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    }
  }

  /** Active, non-deleted definitions in display order (used by public filters / forms). */
  async findActiveByEntityType(entityType: EntityType) {
    return await FieldDefinitionModel.find({ entityType, isActive: true, ...NOT_DELETED })
      .select('-__v -isDeleted')
      .sort({ createdAt: 1 })
      .lean()
  }

  async update(
    id: string,
    set: FieldDefinitionWrite,
    unset: string[] = []
  ): Promise<IFieldDefinition | null> {
    const update: Record<string, unknown> = { $set: set }
    if (unset.length > 0) update.$unset = Object.fromEntries(unset.map((key) => [key, 1]))

    return await FieldDefinitionModel.findOneAndUpdate({ _id: id, ...NOT_DELETED }, update, {
      returnDocument: 'after',
      runValidators: true,
    })
  }

  async toggleStatus(id: string): Promise<IFieldDefinition | null> {
    const fieldDefinition = await this.findById(id)
    if (!fieldDefinition) return null

    fieldDefinition.isActive = !fieldDefinition.isActive
    return await fieldDefinition.save()
  }

  async softDelete(id: string): Promise<IFieldDefinition | null> {
    return await FieldDefinitionModel.findOneAndUpdate(
      { _id: id, ...NOT_DELETED },
      { $set: { isDeleted: true, isActive: false } },
      { returnDocument: 'after' }
    )
  }

  async findByEntityTypeAndFieldKey(entityType: EntityType, fieldKey: string): Promise<IFieldDefinition | null> {
    return await FieldDefinitionModel.findOne({ entityType, fieldKey })
  }

  /** Re-activates a soft-deleted definition with fresh data (fieldKey is unique per entity). */
  async revive(id: string, data: FieldDefinitionWrite): Promise<IFieldDefinition | null> {
    const set: Record<string, unknown> = { isDeleted: false, isActive: data.isActive ?? true }
    const unset: Record<string, 1> = {}
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) unset[key] = 1
      else set[key] = value
    }
    // Stale options/rules from the deleted definition must not leak into the new one.
    if (data.options === undefined) unset.options = 1
    if (data.rules === undefined) unset.rules = 1

    return await FieldDefinitionModel.findOneAndUpdate(
      { _id: id, isDeleted: true },
      { $set: set, ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}) },
      { returnDocument: 'after', runValidators: true }
    )
  }
}
