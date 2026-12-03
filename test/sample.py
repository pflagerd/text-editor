import unittest


class Node:
    def __init__(self, value, next=None):
        self.value = value
        self.next = next


def remove_dups(head: Node) -> Node:
    """Remove duplicate values from an unsorted linked list (2.1)."""
    seen = set()
    node, prev = head, None
    while node:
        if node.value in seen:
            prev.next = node.next   # unlink it
        else:
            seen.add(node.value)
            prev = node
        node = node.next
    return head


class Test(unittest.TestCase):
    def test_remove_dups(self):
        head = Node(1, Node(2, Node(1, Node(3))))
        remove_dups(head)
        self.assertEqual(head.next.next.value, 3)


if __name__ == '__main__':
    unittest.main()
