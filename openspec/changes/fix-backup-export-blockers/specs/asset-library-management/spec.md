## ADDED Requirements

### Requirement: Data Overlays Images Keep Compatible Media

The asset library SHALL require a still image when it replaces an asset that a Data Overlays canvas uses.

#### Scenario: Canvas image is replaced by other media

- **WHEN** a user replaces an asset used by a Data Overlays canvas with a GIF, video, audio or font file
- **THEN** the system refuses the replacement and explains that a Data Overlays canvas uses the asset
- **AND** the stored asset is unchanged

#### Scenario: Canvas starts using the image during its replacement

- **WHEN** a canvas that uses the image is saved while a replacement with other media is still being stored
- **THEN** the replacement is refused and the stored asset is unchanged

#### Scenario: Canvas image is replaced by another still image

- **WHEN** a user confirms a still-image replacement for an asset used by a Data Overlays canvas
- **THEN** the canvas shows the replacement
