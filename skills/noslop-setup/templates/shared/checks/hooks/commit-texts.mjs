const FORMAT = '--format=%h%x00%an%x00%ae%x00%cn%x00%ce%x00%B';
const FIELDS = 6;

export function commitTexts(repository, ...range) {
  const fields = repository.git('log', '--no-show-signature', '-z', FORMAT, ...range).split('\0');
  return Array.from({ length: Math.floor(fields.length / FIELDS) }, (_, index) => {
    const [hash, author, authorEmail, committer, committerEmail, message] = fields.slice(index * FIELDS);
    return {
      hash,
      people: [
        { name: author, email: authorEmail },
        { name: committer, email: committerEmail },
      ],
      message: message.trim(),
    };
  });
}
