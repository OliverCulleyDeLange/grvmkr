import {
	AudioDb,
	defaultVolume,
	effectiveHitVolume,
	ProblemEvent,
	type FileRepositoryI,
	type GridRepositoryI,
	type HitId,
	type InstrumentHit,
	type InstrumentRepositoryI,
	type OnEvent
} from '$lib';
import { encodeMp3 } from '../../audio/mp3_encoder';
import { mixSong, trimSample, type Pcm } from '../../audio/song_mixer';
import { buildSongSchedule, type SongSchedule } from '../../audio/song_schedule';

const SAMPLE_RATE = 44100;

// Renders the whole song as 'Play File' would play it (including volumes, mutes and solo),
// and downloads it as an MP3
export async function exportMp3UseCase(
	onEvent: OnEvent,
	fileStore: FileRepositoryI,
	gridStore: GridRepositoryI,
	instrumentStore: InstrumentRepositoryI
) {
	try {
		const { name, instrumentVolumes } = fileStore.getFile();
		const volumes = { ...instrumentVolumes };
		const schedule = buildSongSchedule(Array.from(gridStore.getGrids().values()), (hit) =>
			instrumentStore.isInstrumentAudible(hit.instrumentId)
		);
		const samples = await loadSamples(schedule, instrumentStore, onEvent);
		if (samples.size === 0) {
			throw new Error('there are no sounds to export. Add some hits, or unmute an instrument');
		}

		const getVolume = ({ instrumentId, hitId }: InstrumentHit) => {
			const instrumentVolume = volumes[instrumentId] ?? defaultVolume;
			const hit = instrumentStore.getInstrument(instrumentId)?.hitTypes.get(hitId);
			return hit ? effectiveHitVolume(hit, instrumentVolume) : instrumentVolume;
		};
		const pcm = mixSong(schedule, samples, getVolume, SAMPLE_RATE);
		download(await encodeMp3(pcm, SAMPLE_RATE), `${name.trim() || 'GrvMkr'}.mp3`);
	} catch (e: unknown) {
		console.error('Error exporting MP3', e);
		onEvent({
			event: ProblemEvent.Mp3ExportFailed,
			reason: e instanceof Error ? e.message : String(e)
		});
	}
}

// Decodes the sample for each hit used in the song.
// Missing samples are reported and left silent, as they are during playback.
async function loadSamples(
	schedule: SongSchedule,
	instrumentStore: InstrumentRepositoryI,
	onEvent: OnEvent
): Promise<Map<HitId, Pcm>> {
	const audioDb = new AudioDb();
	// Decoding with this context resamples everything to SAMPLE_RATE
	const decoder = new OfflineAudioContext(2, 1, SAMPLE_RATE);
	const samples = new Map<HitId, Pcm>();
	const usedHits = new Map(schedule.hits.map(({ hit }) => [hit.hitId, hit]));

	for (const { hitId, instrumentId } of usedHits.values()) {
		const hit = instrumentStore.getInstrument(instrumentId)?.hitTypes.get(hitId);
		if (!hit) continue;
		try {
			const url = await audioDb.loadAudioFileUrl(hit.audioFileName);
			try {
				const response = await fetch(url);
				const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
				const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
					buffer.getChannelData(i)
				);
				samples.set(hitId, trimSample(channels, hit, SAMPLE_RATE));
			} finally {
				URL.revokeObjectURL(url);
			}
		} catch (e: unknown) {
			console.error(`Couldn't load sample ${hit.audioFileName}`, e);
			onEvent({ event: ProblemEvent.MissingSampleAudio, hit });
		}
	}
	return samples;
}

function download(blob: Blob, filename: string) {
	const a = document.createElement('a');
	a.href = URL.createObjectURL(blob);
	a.download = filename;
	a.click();
	// Safari can cancel the download if the URL is revoked straight away
	setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
