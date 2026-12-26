type Place = Readonly<{ uri: string }> | string;

const uriOf = (places: readonly Place[]): string =>
  places.map((place) => (typeof place === 'string' ? place : place.uri)).join('/');

interface FileInMemory {
  readonly uri: string;
  readonly name: string;
  readonly exists: boolean;
  delete: () => void;
  copy: (to: FileInMemory, options: Readonly<{ overwrite: boolean }>) => Promise<void>;
}

interface FolderInMemory {
  readonly uri: string;
  readonly exists: boolean;
  create: () => void;
  list: () => FileInMemory[];
}

type FileSystemInMemory = Readonly<{
  Directory: new (...places: readonly Place[]) => FolderInMemory;
  File: new (...places: readonly Place[]) => FileInMemory;
  Paths: Readonly<{ document: string; cache: FolderInMemory }>;
}>;

/** Stands in for `expo-file-system` in tests. The content of a file is what is on the photo. */
const filesInMemory = (
  files: Map<string, string>,
  beforeCopy: (to: string) => Promise<void>,
): FileSystemInMemory => {
  class Directory implements FolderInMemory {
    readonly uri: string;

    constructor(...places: readonly Place[]) {
      this.uri = uriOf(places);
    }

    get exists(): boolean {
      return true;
    }

    create(): void {}

    list(): FileInMemory[] {
      const own = [...files.keys()].filter((uri) => uri.startsWith(`${this.uri}/`));
      return own.map((uri) => new File(uri));
    }
  }

  class File implements FileInMemory {
    readonly uri: string;

    constructor(...places: readonly Place[]) {
      this.uri = uriOf(places);
    }

    get exists(): boolean {
      return files.has(this.uri);
    }

    get name(): string {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }

    delete(): void {
      if (!files.delete(this.uri)) throw new Error('No such file');
    }

    async copy(to: FileInMemory, { overwrite }: Readonly<{ overwrite: boolean }>): Promise<void> {
      const content = files.get(this.uri);
      if (content === undefined) throw new Error('No such file');
      if (to.exists && !overwrite) throw new Error('It already exists');
      files.set(to.uri, 'half a photo');
      await beforeCopy(to.uri);
      files.set(to.uri, content);
    }
  }

  return { Directory, File, Paths: { document: 'documents', cache: new Directory('cache') } };
};

export { filesInMemory };
