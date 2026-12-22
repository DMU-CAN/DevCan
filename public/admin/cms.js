// Keep the established frontend schema while providing Decap's inferred card image.
CMS.registerEventListener({
  name: 'preSave',
  handler: ({ entry }) => {
    const data = entry.get('data');
    return entry.get('collection') === 'activities'
      ? data.set('imageUrl', data.get('thumbnail'))
      : data;
  }
});
CMS.init();
