declare module 'libraw-wasm-nothread/dist/libraw.js' {
  import type { Metadata, RawImageData, ThumbnailImageData } from 'libraw-wasm-nothread'
  interface Decoder {
    open(bytes: Uint8Array, settings: import('./sensor').RawSettings): void
    metadata(extended: boolean): Metadata
    imageData(): RawImageData
    thumbnailData(): ThumbnailImageData | undefined
    delete(): void
  }
  export default function init(): Promise<{ LibRaw: new () => Decoder }>
}
