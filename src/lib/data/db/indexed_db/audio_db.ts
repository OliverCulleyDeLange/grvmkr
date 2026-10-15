import { AUDIO_DB_NAME, AUDIO_DB_STORES, AUDIO_DB_VERSION, SAMPLE_STORE } from './db_config';

// Wraps indexedDB - giving access to the audio sample files
export class AudioDb {
	async audioExists(fileName: string): Promise<boolean> {
		return this.onDb((db, resolve) => {
			const transaction = db.transaction(SAMPLE_STORE, 'readonly');
			const store = transaction.objectStore(SAMPLE_STORE);
			const request = store.get(fileName);
			request.onsuccess = () => {
				if (request.result) {
					resolve(true);
				} else {
					resolve(false);
				}
			};
			request.onerror = () => resolve(false);
		});
	}

	storeAudio(blob: Blob, filename: string): Promise<string> {
		return this.onDb((db, resolve, reject) => {
			const reader = new FileReader();
			reader.readAsArrayBuffer(blob);

			reader.onload = () => {
				const transaction = db.transaction(SAMPLE_STORE, 'readwrite');
				const store = transaction.objectStore(SAMPLE_STORE);

				const request = store.put({ name: filename, data: reader.result, type: blob.type });
				request.onsuccess = () => resolve(filename);
				request.onerror = () => reject(`Failed to store audio file ${filename}`);
			};

			reader.onerror = (err) => reject(err);
		});
	}

	// Returns the blob URL of the audio file from the DB
	// Rejects promise if nothing found
	async loadAudioFileUrl(fileName: string): Promise<string> {
		const blob = await this.loadAudioBlob(fileName);
		return URL.createObjectURL(blob);
	}

	// Returns the stored audio as a Blob. Older entries did not preserve their MIME type,
	// so keep the generic audio fallback for backwards compatibility.
	async loadAudioBlob(fileName: string): Promise<Blob> {
		return this.onDb((db, resolve, reject) => {
			const transaction = db.transaction(SAMPLE_STORE, 'readonly');
			const store = transaction.objectStore(SAMPLE_STORE);
			const request = store.get(fileName);
			request.onsuccess = () => {
				if (request.result) {
					resolve(new Blob([request.result.data], { type: request.result.type || 'audio/*' }));
				} else {
					reject('loadAudio: onsuccess but no result');
				}
			};
			request.onerror = () => reject(request.error);
		});
	}

	async deleteAllAudio(): Promise<void> {
		return this.onDb((db, resolve) => {
			const transaction = db.transaction(SAMPLE_STORE, 'readwrite');
			const store = transaction.objectStore(SAMPLE_STORE);
			const request = store.clear();
			request.onsuccess = () => resolve();
			request.onerror = () => resolve();
		});
	}

	private onDb<T>(
		doStuff: (
			db: IDBDatabase,
			resolve: (val: T | PromiseLike<T>) => void,
			reject: (reason?: unknown) => void
		) => void
	): Promise<T> {
		return new Promise((resolve, reject) => {
			const request = indexedDB.open(AUDIO_DB_NAME, AUDIO_DB_VERSION);

			request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
				console.log(`Upgrading ${AUDIO_DB_NAME}`);
				const db = (event.target as IDBOpenDBRequest).result;
				AUDIO_DB_STORES.forEach((storeName) => {
					if (!db.objectStoreNames.contains(storeName)) {
						db.createObjectStore(storeName, { keyPath: 'name' });
						console.log(`Upgrading: created object store [${storeName}]`);
					}
				});
			};

			request.onsuccess = (event: Event) => {
				const db = (event.target as IDBOpenDBRequest).result;
				try {
					doStuff(db, resolve, reject);
				} catch (error) {
					reject(error);
				}
			};
			request.onerror = () => reject(request.error);
			request.onblocked = () => reject(new Error(`Opening ${AUDIO_DB_NAME} was blocked`));
		});
	}
}
