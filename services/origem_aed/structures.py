"""Nós encadeados e vetores de capacidade explícita para a atividade de AED."""
from dataclasses import dataclass


@dataclass(slots=True)
class Node:
    value: object
    next: "Node | None" = None


class LinkedList:
    def __init__(self):
        self.head = self.tail = None
        self.size = 0

    def prepend(self, value):
        self.head = Node(value, self.head)
        if self.tail is None:
            self.tail = self.head
        self.size += 1

    def append(self, value):
        node = Node(value)
        if self.tail is None:
            self.head = node
        else:
            self.tail.next = node
        self.tail = node
        self.size += 1

    def pop_front(self):
        if self.head is None:
            raise IndexError("lista vazia")
        value = self.head.value
        self.head = self.head.next
        if self.head is None:
            self.tail = None
        self.size -= 1
        return value

    def remove(self, value):
        previous, node = None, self.head
        while node is not None:
            if node.value == value:
                if previous is None:
                    self.pop_front()
                else:
                    previous.next = node.next
                    if node is self.tail:
                        self.tail = previous
                    self.size -= 1
                return True
            previous, node = node, node.next
        return False

    def __len__(self):
        return self.size

    def __iter__(self):
        node = self.head
        while node is not None:
            yield node.value
            node = node.next


class Stack:
    def __init__(self):
        self.items = LinkedList()

    def push(self, value):
        self.items.prepend(value)

    def pop(self):
        return self.items.pop_front()

    def peek(self):
        if self.items.head is None:
            raise IndexError("pilha vazia")
        return self.items.head.value

    def __len__(self):
        return self.items.size

    def __iter__(self):
        return iter(self.items)

    def __bool__(self):
        return self.items.size > 0


class Queue:
    def __init__(self):
        self.items = LinkedList()

    def put(self, value):
        self.items.append(value)

    def get(self):
        return self.items.pop_front()

    def __len__(self):
        return self.items.size

    def __iter__(self):
        return iter(self.items)


class CircularQueue:
    def __init__(self, capacity):
        if capacity < 1:
            raise ValueError("capacidade deve ser positiva")
        self.slots = [None] * capacity
        self.head = self.size = 0

    def put(self, value):
        if self.size == len(self.slots):
            raise OverflowError("fila cheia")
        self.slots[(self.head + self.size) % len(self.slots)] = value
        self.size += 1

    def get(self):
        if not self.size:
            raise IndexError("fila vazia")
        value = self.slots[self.head]
        self.slots[self.head] = None
        self.head = (self.head + 1) % len(self.slots)
        self.size -= 1
        return value


class HashTable:
    """Encadeamento separado, com rehash ao exceder 75% de ocupação."""
    def __init__(self, capacity=8):
        if capacity < 1:
            raise ValueError("capacidade deve ser positiva")
        self.buckets = [LinkedList() for _ in range(capacity)]
        self.size = 0

    def _bucket(self, key):
        return self.buckets[hash(key) % len(self.buckets)]

    def items(self):
        for chain in self.buckets:
            yield from chain

    def remove(self, key):
        bucket = self._bucket(key)
        for entry in bucket:
            if entry[0] == key:
                bucket.remove(entry)
                self.size -= 1
                return True
        return False

    def get(self, key, default=None):
        for entry in self._bucket(key):
            if entry[0] == key:
                return entry[1]
        return default

    def set(self, key, value):
        bucket = self._bucket(key)
        for entry in bucket:
            if entry[0] == key:
                entry[1] = value
                return
        bucket.append([key, value])
        self.size += 1
        if self.size * 4 > len(self.buckets) * 3:
            old = self.buckets
            self.buckets = [LinkedList() for _ in range(len(old) * 2)]
            for chain in old:
                for entry in chain:
                    self._bucket(entry[0]).append(entry)


@dataclass(slots=True)
class TreeNode:
    key: object
    value: object
    left: "TreeNode | None" = None
    right: "TreeNode | None" = None


class SearchTree:
    def __init__(self):
        self.root = None

    def set(self, key, value):
        if self.root is None:
            self.root = TreeNode(key, value)
            return
        node = self.root
        while node.key != key:
            side = "left" if key < node.key else "right"
            child = getattr(node, side)
            if child is None:
                setattr(node, side, TreeNode(key, value))
                return
            node = child
        node.value = value

    def get(self, key):
        node = self.root
        while node is not None:
            if key == node.key:
                return node.value
            node = node.left if key < node.key else node.right
        raise KeyError(key)

    def items(self):
        stack = Stack()
        node = self.root
        while node is not None or stack:
            while node is not None:
                stack.push(node)
                node = node.left
            node = stack.pop()
            yield node.key, node.value
            node = node.right

    def remove(self, key):
        parent, node = None, self.root
        while node is not None and node.key != key:
            parent, node = node, node.left if key < node.key else node.right
        if node is None:
            return False
        if node.left is not None and node.right is not None:
            successor_parent, successor = node, node.right
            while successor.left is not None:
                successor_parent, successor = successor, successor.left
            node.key, node.value = successor.key, successor.value
            parent, node = successor_parent, successor
        child = node.left if node.left is not None else node.right
        if parent is None:
            self.root = child
        elif node is parent.left:
            parent.left = child
        else:
            parent.right = child
        return True

