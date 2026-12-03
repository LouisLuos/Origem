import logging
from datetime import datetime, timezone
from threading import Event as StopEvent, Lock, Thread

from .algorithms import binary_search, sequential_search
from .concurrency import BufferClosed, SyncBuffer
from .models import Event, Snapshot
from .structures import HashTable, Queue


class Store:
    def __init__(self, threshold=85, history_size=256):
        if not 0 < threshold <= 100 or history_size < 1:
            raise ValueError("limiar ou capacidade inválidos")
        self.snapshot = Snapshot(memory_threshold_percent=threshold)
        self.history = Queue()
        self.history_size = history_size
        self.sequence = 0
        self.states = HashTable()
        self.container_states = HashTable()
        self.lock = Lock()

    def _event(self, source, kind, state, now):
        self.sequence += 1
        if len(self.history) == self.history_size:
            self.history.get()
        self.history.put(Event(id=self.sequence, timestamp=now, source=source, kind=kind, state=state))

    def _transition(self, source, kind, state, now, initial=True):
        old = self.states.get((source, kind))
        if old != state:
            self.states.set((source, kind), state)
            if initial or old is not None:
                self._event(source, kind, state, now)

    def _memory(self, percent):
        return "high" if percent >= self.snapshot.memory_threshold_percent else "normal"

    def update(self, source, value, error=None):
        now = datetime.now(timezone.utc)
        with self.lock:
            setattr(self.snapshot, source, value)
            self.snapshot.sampled_at[source] = now
            if error:
                self.snapshot.errors[source] = error
                self._transition(source, "collection", "unavailable", now)
                return
            self.snapshot.errors.pop(source, None)
            self._transition(source, "collection", "available", now, initial=False)
            if source == "host":
                state = self._memory(value.memory_percent)
                self._transition("host", "memory", state, now, initial=state == "high")
            elif source == "services":
                for row in value:
                    self._transition(row.name, "health", "up" if row.healthy else "down", now)
            elif source == "network":
                state = "available" if value.probe_available else "degraded"
                self._transition("network", "network", state, now, initial=False)
                if value.packet_loss_percent is not None:
                    loss_state = "packet_loss" if value.packet_loss_percent > 0 else "no_loss"
                    self._transition("network", "network", loss_state, now, initial=loss_state == "packet_loss")
            elif source == "containers":
                current = HashTable()
                for row in value:
                    old = self.container_states.get(row.id)
                    if old is None or old.status != row.status:
                        self._event(row.name, "container", row.status, now)
                    if old and old.restarts != row.restarts:
                        self._event(row.name, "container", "restarted", now)
                    if row.oom_killed and (old is None or not old.oom_killed):
                        self._event(row.name, "container", "oom_killed", now)
                    if row.memory_limit_bytes and row.memory_usage_bytes is not None:
                        state = self._memory(100 * row.memory_usage_bytes / row.memory_limit_bytes)
                        old_alarm = self.states.get((row.id, "memory"))
                        if old_alarm != state and (old_alarm is not None or state == "high"):
                            self._event(row.name, "memory", state, now)
                        self.states.set((row.id, "memory"), state)
                    current.set(row.id, row)
                for ident, removed in self.container_states.items():
                    if current.get(ident) is None:
                        self._event(removed.name, "container", "removed", now)
                        self.states.remove((ident, "memory"))
                self.container_states = current

    def read(self):
        with self.lock:
            return self.snapshot.model_copy(deep=True)

    def events(self, after, limit):
        with self.lock:
            return [item for item in self.history if item.id > after][:limit]

    def event(self, event_id):
        with self.lock:
            items = list(self.history)
        index = binary_search(items, event_id, key=lambda item: item.id)
        return items[index] if index >= 0 else None

    def service(self, name):
        with self.lock:
            rows = self.snapshot.services
            if rows is None:
                raise LookupError("sem amostra")
            index = sequential_search(rows, name, key=lambda item: item.name)
            return rows[index] if index >= 0 else None

    def network(self):
        with self.lock:
            return self.snapshot.network.model_copy(deep=True) if self.snapshot.network else None


class Collector:
    """Um produtor por fonte; um consumidor publica amostras e transições."""
    def __init__(self, sources, store, interval):
        if interval <= 0:
            raise ValueError("intervalo deve ser positivo")
        self.stop = StopEvent()
        self.buffer = SyncBuffer(8)
        self.sources = sources
        self.store = store
        self.interval = interval
        self.threads = []

    def produce(self, name, collect):
        while not self.stop.is_set():
            try:
                sample = (name, collect(), None)
            except Exception as exc:
                # Uma fonte indisponível não derruba as demais nem expõe URLs ou credenciais.
                logging.getLogger(__name__).warning("%s: %s", name, type(exc).__name__)
                sample = (name, None, type(exc).__name__)
            try:
                self.buffer.put(sample)
            except BufferClosed:
                return
            self.stop.wait(self.interval)

    def consume(self):
        while True:
            try:
                sample = self.buffer.get()
            except BufferClosed:
                return
            self.store.update(*sample)

    def start(self):
        self.threads = [Thread(target=self.consume, name="publish")]
        for name, source in self.sources.items():
            self.threads.append(Thread(target=self.produce, args=(name, source), name=name))
        for thread in self.threads:
            thread.start()

    def close(self):
        self.stop.set()
        self.buffer.close()
        for thread in self.threads:
            thread.join()
