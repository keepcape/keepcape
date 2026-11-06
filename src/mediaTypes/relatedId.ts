import { Reader } from "@foxycape/core";

export const getSimpleId = (reader: Reader) => reader.context?.id ?? ''