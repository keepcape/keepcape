
export const omitEmpty = (value?: string) => {
    if (typeof value !== 'string') {
        return value
    }
    if (value == null || value === '') {
        return undefined
    }
    const text = value?.trim()
    return text ? text : undefined
}