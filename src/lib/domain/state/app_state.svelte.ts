import {
	CellToolsEvent,
	CellToolsStore,
	defaultVolume,
	ErrorStore,
	FileStore,
	GridEvent,
	InstrumentEvent,
	InstrumentStore,
	loadFileUseCase,
	newGrooveUseCase,
	WorkerPlaybackStore,
	ProblemEvent,
	removeInstrumentUseCase,
	saveFileUseCase,
	togglePlayFileFromRecentlyPlayedUseCase,
	togglePlayFileUseCase,
	togglePlayGridUseCase,
	ToolbarEvent,
	UiEvent,
	GridStore,
	type AppEvent,
	type CellLocator,
	type GrvMkrFile,
	type GrvMkrFileId,
	type StartCellSelection,
	type TappedGridCell,
	addInstrumentUseCase,
	addHitUseCase,
	moveInstrumentDownUseCase,
	syncGrids,
	maybeShowInfoForFirstTimeUseCase,
	UiStore,
	HelpEvent,
	loadExampleFileUseCase,
	exportMp3UseCase
} from '$lib';
import { moveInstrumentUpUseCase } from '../use_case/instrument/moveInstrumentUpUseCase';
import { syncInstruments } from '../use_case/instrument/sync';
import type { PlaybackControllerI } from '../interface/PlaybackControllerI';
import { clamp } from '$lib/util/math';

export class AppStateStore {
	private pointerDownSelection: { locator: CellLocator; wasSelected: boolean } | undefined;
	public instrumentStore: InstrumentStore = new InstrumentStore(this.onEvent.bind(this));
	public fileStore: FileStore = new FileStore(this.onEvent.bind(this));
	public gridStore: GridStore = new GridStore(this.onEvent.bind(this));
	public errorStore: ErrorStore = new ErrorStore();
	// Use WorkerPlaybackStore for better timing isolation
	public playbackStore: PlaybackControllerI = new WorkerPlaybackStore(this.instrumentStore);
	public cellToolsStore: CellToolsStore = new CellToolsStore();
	public uiStore: UiStore = new UiStore(
		this.gridStore,
		this.instrumentStore,
		this.fileStore,
		this.errorStore,
		this.playbackStore,
		this.cellToolsStore
	);

	async onEvent(event: AppEvent) {
		this.logEvent(event);
		switch (event.event) {
			case UiEvent.Mounted:
				maybeShowInfoForFirstTimeUseCase(this.uiStore);
				this.initialise();
				break;
			case UiEvent.Copy:
				this.gridStore.copyCurrentlySelectedCells();
				this.cellToolsStore.setCellsCopied();
				break;
			case UiEvent.Paste:
				this.gridStore.pasteCells(this.instrumentStore.getInstruments());
				break;
			case UiEvent.TypeHitKey:
				this.onTypeHitKey(event.key);
				break;
			case UiEvent.ClearHits:
				this.onClearHits();
				break;
			case UiEvent.MoveCellSelection:
				this.gridStore.moveCellSelection(event.direction);
				this.updateCellTools();
				break;
			case UiEvent.PlayPause:
				togglePlayFileFromRecentlyPlayedUseCase(
					this.gridStore,
					this.instrumentStore,
					this.playbackStore,
					this.uiStore.getScreenWidth()
				);
				break;
			case CellToolsEvent.Merge:
				this.gridStore.mergeCurrentlySelectedCells();
				this.updateCellTools();
				break;
			case CellToolsEvent.UnMerge:
				this.gridStore.unMergeCurrentlySelectedCell();
				this.updateCellTools();
				break;
			case CellToolsEvent.SelectHitOption:
				this.gridStore.setCurrentlySelectedCellHits(event.instrumentHits);
				break;
			case GridEvent.TogglePlayingGrid:
				togglePlayGridUseCase(
					event.gridId,
					this.gridStore,
					this.instrumentStore,
					this.playbackStore
				);
				break;
			case GridEvent.TappedGridCell:
				this.onTapGridCell(event);
				break;
			case GridEvent.StartCellSelection:
				this.onStartCellSelection(event);
				break;
			case GridEvent.ChangeCellSelection:
				this.onChangeCellSelection(event.locator);
				break;
			case GridEvent.RemoveGrid:
				this.gridStore.removeGrid(event);
				syncGrids(this.fileStore, this.gridStore);
				break;
			case GridEvent.AddGrid:
				this.gridStore.addDefaultGrid(this.instrumentStore.getInstruments());
				syncGrids(this.fileStore, this.gridStore);
				break;
			case GridEvent.DuplicateGrid:
				this.gridStore.duplicateGrid(event.gridId).then(() => {
					syncGrids(this.fileStore, this.gridStore);
				});
				break;
			case GridEvent.RepetitionsChanged:
				this.gridStore.updateRepetitions(event.gridId, event.repetitions);
				break;
			case GridEvent.BpmChanged:
				this.gridStore.updateBpm(event.gridId, event.bpm);
				this.playbackStore.restartInterval();
				break;
			case GridEvent.BarsChanged:
				this.gridStore.updateBars(event.gridId, event.bars);
				break;
			case GridEvent.GridSizeChanged:
				this.gridStore.updateSize(event.gridId, event.beats_per_bar, event.beat_divisions);
				break;
			case GridEvent.NameChanged:
				this.gridStore.updateName(event.gridId, event.name);
				break;
			case GridEvent.MoveGridDown:
				this.gridStore.moveGrid('down', event.gridId);
				break;
			case GridEvent.MoveGridUp:
				this.gridStore.moveGrid('up', event.gridId);
				break;
			case GridEvent.VolumeChanged: {
				let newVolume: number | undefined;
				if (event.volume !== undefined) {
					newVolume = clamp(event.volume, 0, 1);
				} else if (event.delta !== undefined) {
					const currentVolume = this.fileStore.getInstrumentVolume(event.instrumentId);
					newVolume = clamp(currentVolume + event.delta / 100, 0, 1);
				}
				if (newVolume !== undefined) {
					this.fileStore.setInstrumentVolume(event.instrumentId, newVolume);
					this.instrumentStore.applyInstrumentVolumeToAudio(event.instrumentId, newVolume);
				}
				break;
			}
			case GridEvent.MuteInstrument:
				this.instrumentStore.onToggleMute(event.instrumentId);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case GridEvent.SoloInstrument:
				this.instrumentStore.onToggleSolo(event.instrumentId);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case GridEvent.ToggleToolsExpansion:
				this.gridStore.toggleToolsExpansion(event.id);
				break;
			case GridEvent.ScrolledToGrid:
				this.gridStore.onScrolledToGrid();
				break;
			case InstrumentEvent.RemoveInstrument:
				removeInstrumentUseCase(
					event.instrumentId,
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.AddInstrument:
				addInstrumentUseCase(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.RenameInstrument:
				this.instrumentStore.onChangeName(event.newName, event.instrumentId);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.AddHit:
				addHitUseCase(
					event.instrumentId,
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.MoveUp:
				moveInstrumentUpUseCase(
					event.instrumentId,
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.MoveDown:
				moveInstrumentDownUseCase(
					event.instrumentId,
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.ChangeHitKey:
				this.instrumentStore.onChangeHitKey(event.newKey, event.instrumentId, event.hitId);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.ChangeHitDescription:
				this.instrumentStore.onChangeHitDescription(
					event.description,
					event.instrumentId,
					event.hitId
				);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.ChangeHitVolume:
				this.instrumentStore.onChangeHitVolume(
					event.volumeMultiplier,
					event.instrumentId,
					event.hitId,
					this.fileStore.getInstrumentVolume(event.instrumentId)
				);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.ChangeSample:
				await this.instrumentStore.onChangeSample(event.file, event.instrumentId, event.hitId);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.ChangeSampleTrim:
				this.instrumentStore.onChangeSampleTrim(
					event.startSeconds,
					event.endSeconds,
					event.instrumentId,
					event.hitId
				);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.RemoveHit:
				this.instrumentStore.removeHit(event.instrumentId, event.hitId);
				await syncInstruments(
					this.fileStore,
					this.gridStore,
					this.instrumentStore,
					this.cellToolsStore
				);
				break;
			case InstrumentEvent.PlayHit:
				this.instrumentStore.playHit(event.instrumentHit);
				break;
			case ToolbarEvent.New:
				newGrooveUseCase(this.fileStore, this.gridStore, this.instrumentStore);
				break;
			case ToolbarEvent.Save:
				saveFileUseCase(
					this.onEvent.bind(this),
					this.fileStore,
					this.gridStore,
					this.instrumentStore
				);
				break;
			case ToolbarEvent.ExportMp3:
				await this.exportMp3();
				break;
			case ToolbarEvent.LoadFile:
				await loadFileUseCase(
					this.onEvent.bind(this),
					event.file,
					this.fileStore,
					this.instrumentStore,
					this.gridStore,
					this.playbackStore
				);
				this.applyFileVolumesToAudio(this.fileStore.getFile());
				break;
			case ToolbarEvent.LoadLocalGroove:
				this.loadGroove(event.id);
				break;
			case ToolbarEvent.DeleteLocalGroove:
				this.deleteGroove(event.id);
				break;
			case ToolbarEvent.DismissError:
				this.errorStore.dismissError(event.id);
				break;
			case ToolbarEvent.GrooveSelectorShown:
				this.fileStore.updateAllFiles();
				break;
			case ToolbarEvent.FileNameChanged:
				this.updateFile((file) => {
					file.name = event.fileName;
				});
				break;
			case ToolbarEvent.TogglePlayingFile:
				togglePlayFileUseCase(
					this.gridStore,
					this.instrumentStore,
					this.playbackStore,
					this.uiStore.getScreenWidth()
				);
				break;
			case HelpEvent.Reset:
				this.reset();
				break;
			case HelpEvent.Debug:
				this.uiStore.toggleShowDebug();
				break;
			case HelpEvent.LoadExampleFile:
				await loadExampleFileUseCase(
					this.onEvent.bind(this),
					this.fileStore,
					this.instrumentStore,
					this.gridStore,
					this.playbackStore
				);
				this.applyFileVolumesToAudio(this.fileStore.getFile());
				break;
			case ProblemEvent.MissingSampleAudio:
			case ProblemEvent.DatabaseError:
			case ProblemEvent.LoadedNonGrooveFile:
			case ProblemEvent.LoadedInvalidGrooveFile:
			case ProblemEvent.Mp3ExportFailed:
				this.errorStore.addError(event);
				break;
			case ProblemEvent.DebugLog:
				this.errorStore.debugLog(event);
				break;
		}
	}

	// TODO Extract these below into use cases
	updateCellTools() {
		this.cellToolsStore.updateCellTools(this.gridStore, this.instrumentStore);
	}

	// Filters chatty events, and logs
	private logEvent(event: AppEvent) {
		if (event.event === ProblemEvent.DebugLog) console.debug(event.msg);
	}

	// Sets the hit matching `key` on all currently selected cells.
	// Each cell's row instrument is checked for a hit with that key; unmatched cells are unchanged.
	// The first matched hit is played for audio feedback.
	private async onTypeHitKey(key: string) {
		const applied = this.gridStore.setCurrentlySelectedCellHitsByKey(key);
		if (applied.length > 0) {
			await this.instrumentStore.playHit(applied[0]);
		}
		this.updateCellTools();
	}

	private async exportMp3() {
		if (this.uiStore.exportingMp3) return;
		this.uiStore.exportingMp3 = true;
		try {
			await exportMp3UseCase(
				this.onEvent.bind(this),
				this.fileStore,
				this.gridStore,
				this.instrumentStore
			);
		} finally {
			this.uiStore.exportingMp3 = false;
		}
	}

	private onClearHits() {
		this.gridStore.clearCurrentlySelectedCellHits();
		this.updateCellTools();
	}

	// A first click only selects a cell. Clicking it again cycles and previews its hit.
	async onTapGridCell(event: TappedGridCell) {
		if (event.shiftHeld) {
			this.gridStore.selectUpTo(event.locator);
		} else {
			const pointerSelection = this.pointerDownSelection;
			const pointerMatches =
				pointerSelection?.locator.grid === event.locator.grid &&
				pointerSelection.locator.row === event.locator.row &&
				pointerSelection.locator.cell === event.locator.cell;
			const wasSelected = pointerMatches
				? pointerSelection.wasSelected
				: this.gridStore.isCellSelected(event.locator);

			if (wasSelected) {
				this.gridStore.onTapGridCell(event.locator);
				const hit = this.gridStore.getHitAt(event.locator);
				this.instrumentStore?.playHit(hit);
			} else {
				this.gridStore.onStartCellSelection(event.locator);
			}
		}
		this.pointerDownSelection = undefined;
		this.updateCellTools();
	}

	onStartCellSelection(event: StartCellSelection) {
		this.pointerDownSelection = {
			locator: event.locator,
			wasSelected: this.gridStore.isCellSelected(event.locator)
		};
		if (!event.shiftHeld) {
			this.gridStore.onStartCellSelection(event.locator);
		}
		this.updateCellTools();
	}

	onChangeCellSelection(locator: CellLocator) {
		this.gridStore.selectUpTo(locator);
		this.updateCellTools();
	}

	async loadGroove(id: GrvMkrFileId) {
		this.playbackStore.stop();
		const newWorkingFile = await this.fileStore.loadGroove(id);
		console.log('Loaded file:', newWorkingFile);
		await this.gridStore.replaceGrids(Array.from(newWorkingFile.grids.values()), false);
		await this.instrumentStore.replaceInstruments(Array.from(newWorkingFile.instruments.values()));
		this.applyFileVolumesToAudio(newWorkingFile);
	}

	async deleteGroove(id: GrvMkrFileId) {
		await this.fileStore.deleteGroove(id);
	}

	// Clears the DBs and refreshes
	async reset() {
		// Clear Stores
		await this.gridStore.reset();
		await this.fileStore.reset();
		await this.instrumentStore.reset();
		localStorage.clear();
		window.location.reload();
	}

	// Gets the working file's instruments and grids, and initialises the stores.
	async initialise() {
		const workingFile = await this.fileStore.initialise();
		console.log('Working file:', $state.snapshot(workingFile));

		const instruments = await this.instrumentStore.initialise(workingFile.instruments);
		await this.fileStore.setInstruments(instruments);

		const grids = await this.gridStore.initialise(workingFile.grids, instruments);
		await this.fileStore.setGrids(grids);

		this.applyFileVolumesToAudio(workingFile);
	}

	private applyFileVolumesToAudio(file: GrvMkrFile) {
		const volumes = file.instrumentVolumes ?? {};
		for (const id of file.instruments.keys()) {
			this.instrumentStore.applyInstrumentVolumeToAudio(id, volumes[id] ?? defaultVolume);
		}
	}

	// Updates grid in state and DB
	updateFile(withFile: (file: GrvMkrFile) => void) {
		withFile(this.fileStore.file);
		this.fileStore.trySaveFile();
	}
}
