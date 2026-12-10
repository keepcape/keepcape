import { IFileUrlParser } from "@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser";
import { ISimpleIdProvider } from "@foxycape/core/kernal/services/identity/ISimpleIdProvider";
import type { IGlobalWorker } from "@/workers/IGlobalWorker";
import { simpleIdFromByteSource } from "./simpleIdSample";

export class SimpleIdProvider implements ISimpleIdProvider {
    constructor(
        private readonly fileUrlParser: IFileUrlParser,
        private readonly globalWorker: IGlobalWorker,
    ) {
    }

    getSimpleId = async (url: any): Promise<string> => {
        const parsed = await this.fileUrlParser.parse(url);
        const source = parsed.byteSource;
        if (!source) {
            throw new Error("Unable to read file bytes");
        }
        try {
            return await simpleIdFromByteSource(source, (blob) => this.globalWorker.computeMd5(blob));
        } finally {
            await source.close();
        }
    }
}
